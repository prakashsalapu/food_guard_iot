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
      theme: 'outline';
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
    setError('');
    setOfferReset(false);
    setVerifying(false);

    async function prepare() {
      const sdk = await loadGoogle();
      // Strict Mode may already have disposed this mount while the SDK was loading.
      if (!active || !host) return;
      const flow = await googleApi.start();
      if (!active) return;
      if (flow.clientId !== clientId) {
        setError('Google sign-in configuration does not match this service.');
        return;
      }
      sdk.initialize({
        client_id: flow.clientId,
        nonce: flow.nonce,
        ux_mode: 'popup',
        auto_select: false,
        button_auto_select: false,
        callback: async ({ credential }) => {
          if (!active || exchanged || !credential) return;
          exchanged = true;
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
        },
      });

      let renderedWidth = 0;
      function render(width: number) {
        if (!host || !active || exchanged || width === renderedWidth || width <= 0) return;
        renderedWidth = width;
        host.replaceChildren();
        sdk.renderButton(host, {
          type: 'standard', shape: 'pill', theme: 'outline', size: 'large',
          text: 'continue_with', logo_alignment: 'center', width,
        });
      }
      const fitButton = () => render(Math.min(400, host.clientWidth));
      fitButton();
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(fitButton);
        observer.observe(host);
      }
    }
    void prepare().catch((failure: unknown) => {
      if (active) setError(failure instanceof Error && failure.message.startsWith('Google could not load')
        ? failure.message : apiError(failure).message);
    });
    return () => {
      active = false;
      observer?.disconnect();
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
