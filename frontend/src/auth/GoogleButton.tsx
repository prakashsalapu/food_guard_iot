import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiError, googleApi } from './api';
import { homePath, type RegistrationInput } from './contracts';

type IdentityClient = {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback: (response: { credential?: string }) => void;
    ux_mode: 'popup';
    auto_select: false;
    button_auto_select: false;
  }): void;
  renderButton(
    element: HTMLElement,
    options: {
      shape: 'pill';
      type: 'standard';
      theme: 'outline' | 'filled_black';
      size: 'large';
      text: 'continue_with';
      width: number;
      logo_alignment: 'center';
    },
  ): void;
};
declare global {
  interface Window {
    google?: { accounts?: { id?: IdentityClient } };
  }
}
let loading: Promise<IdentityClient> | undefined;
type GoogleFlow = Awaited<ReturnType<typeof googleApi.start>>;
let configured: { sdk: IdentityClient; flow: GoogleFlow; expiresAt: number } | undefined;
let preparing: Promise<NonNullable<typeof configured>> | undefined;
let receiveCredential: ((flow: GoogleFlow, credential: string) => void) | undefined;
function loadGoogle() {
  const existing = window.google?.accounts?.id;
  if (existing) return Promise.resolve(existing);
  loading ??= new Promise<IdentityClient>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(
        new Error(
          'Google could not load. Check your connection and browser settings.',
        ),
      );
    };
    const timer = window.setTimeout(fail, 12000);
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      const client = window.google?.accounts?.id;
      if (client) resolve(client);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function prepareGoogle(sdk: IdentityClient, clientId: string) {
  if (configured?.sdk === sdk && configured.flow.clientId === clientId && configured.expiresAt > Date.now()) return configured;
  if (preparing) return preparing;
  const startedAt = Date.now();
  const pending = googleApi.start().then(flow => {
    if (flow.clientId !== clientId) throw new Error('Google sign-in configuration does not match this service.');
    const result = { sdk, flow, expiresAt: startedAt + 9 * 60_000 };
    sdk.initialize({
      client_id: flow.clientId, nonce: flow.nonce, ux_mode: 'popup', auto_select: false, button_auto_select: false,
      callback: ({ credential }) => {
        if (credential && configured === result && receiveCredential) receiveCredential(flow, credential);
      },
    });
    configured = result;
    return result;
  });
  preparing = pending;
  try { return await pending; } finally { if (preparing === pending) preparing = undefined; }
}

export function GoogleButton({
  signup = false,
  role,
}: {
  signup?: boolean;
  role?: RegistrationInput['role'];
}) {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  const container = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const destination = useRef({ role, navigate });
  const [attempt, setAttempt] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [offerReset, setOfferReset] = useState(false);

  useEffect(() => { destination.current = { role, navigate }; }, [role, navigate]);

  useEffect(() => {
    const host = container.current;
    if (!clientId || !host) return;
    let active = true;
    let exchanged = false;
    let observer: ResizeObserver | undefined;
    let themeObserver: MutationObserver | undefined;
    let resizeListener: (() => void) | undefined;
    let expiry: number | undefined;
    let listener: typeof receiveCredential;
    setError('');
    setOfferReset(false);
    setVerifying(false);

    async function prepare() {
      const sdk = await loadGoogle();
      // Strict Mode may already have disposed this mount while the SDK was loading.
      if (!active || !host) return;
      const ready = await prepareGoogle(sdk, clientId!);
      if (!active) return;
      listener = handleCredential;
      receiveCredential = listener;
      expiry = window.setTimeout(() => { if (active && !exchanged) setAttempt(value => value + 1); }, Math.max(0, ready.expiresAt - Date.now()));

      async function handleCredential(flow: GoogleFlow, credential: string) {
          if (!active || exchanged) return;
          exchanged = true;
          if (configured === ready) configured = undefined;
          setVerifying(true);
          try {
            const result = await googleApi.exchange(flow.flowId, credential);
            if (!active) return;
            const { navigate, role } = destination.current;
            if (result.step === 'authenticated') navigate(homePath(result.user), { replace: true });
            else navigate(result.step === 'onboard' && !role ? '/register' : '/register/google',
              { state: { flowId: flow.flowId, role }, replace: true });
          } catch (failure) {
            if (active) {
              setVerifying(false);
              const problem = apiError(failure);
              setError(problem.message);
              setOfferReset(problem.code === 'PASSWORD_RESET_REQUIRED' && problem.message === 'Please reset your password before signing in.');
            }
          }
      }

      let renderedWidth = 0;
      let renderedTheme = '';
      function render(width: number) {
        const theme = document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline';
        if (!host || !active || exchanged || (width === renderedWidth && theme === renderedTheme) || width <= 0) return;
        renderedWidth = width;
        renderedTheme = theme;
        host.replaceChildren();
        sdk.renderButton(host, {
          type: 'standard', shape: 'pill', theme, size: 'large',
          text: 'continue_with', logo_alignment: 'center', width,
        });
      }
      const fitButton = () => render(Math.min(400, host.clientWidth));
      fitButton();
      themeObserver = new MutationObserver(fitButton);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(fitButton);
        observer.observe(host);
      } else {
        resizeListener = fitButton;
        window.addEventListener('resize', fitButton);
      }
    }
    void prepare().catch((failure: unknown) => {
      if (active) setError(failure instanceof Error && (failure.message.startsWith('Google could not load') || failure.message.startsWith('Google sign-in configuration'))
        ? failure.message : apiError(failure).message);
    });
    return () => {
      active = false;
      window.clearTimeout(expiry);
      if (receiveCredential === listener) receiveCredential = undefined;
      observer?.disconnect();
      themeObserver?.disconnect();
      if (resizeListener) window.removeEventListener('resize', resizeListener);
      host.replaceChildren();
    };
  }, [clientId, attempt]);

  return (
    <div className="auth-social">
      <div className="auth-divider"><span />OR CONTINUE WITH<span /></div>
      <div ref={container} className="gis-button" hidden={!clientId || !!error} inert={verifying} />
      {!clientId && <p>Google {signup ? 'sign-up' : 'sign-in'} is unavailable.</p>}
      {verifying && <p role="status">Verifying your Google account...</p>}
      {error && <p role="alert">{error} <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button></p>}
      {offerReset && <p><Link to="/forgot-password">Reset your password</Link></p>}
    </div>
  );
}
