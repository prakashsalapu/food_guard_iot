import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { googleApi } from './api';
import { GoogleUnavailable } from './AuthLayout';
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
      type: 'standard';
      theme: 'outline';
      size: 'large';
      text: 'continue_with';
      width: number;
      click_listener: () => void;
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
  const selected = useRef(role);
  useEffect(() => {
    selected.current = role;
  }, [role]);
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(false);
  const [buttonReady, setButtonReady] = useState(false);
  useEffect(() => {
    const element = container.current;
    if (!clientId || !element) return;
    let active = true;
    let exchanging = false;
    let initializationStage = 'sdk';
    let chooserTimer: number | undefined;
    const stopWaiting = () => {
      if (chooserTimer !== undefined) window.clearTimeout(chooserTimer);
      chooserTimer = undefined;
    };
    const report = (message: string) => {
      if (active) {
        setMessage(message);
        setRetry(true);
      }
    };
    async function initialize() {
      setMessage('Loading Google sign-in…');
      setRetry(false);
      setButtonReady(false);
      const sdk = await loadGoogle();
      if (!active) return;
      initializationStage = 'start';
      const flow = await googleApi.start();
      if (!active || !element) return;
      if (flow.clientId !== clientId) {
        report('Google sign-in configuration does not match this service.');
        return;
      }
      initializationStage = 'render';
      sdk.initialize({
        client_id: clientId,
        nonce: flow.nonce,
        ux_mode: 'popup',
        auto_select: false,
        button_auto_select: false,
        callback: ({ credential }) => {
          if (!active || exchanging) return;
          stopWaiting();
          if (!credential) {
            report('Google sign-in was not completed. Try again.');
            return;
          }
          exchanging = true;
          element.replaceChildren();
          setButtonReady(false);
          setRetry(false);
          setMessage('Verifying your Google account…');
          void googleApi
            .exchange(flow.flowId, credential)
            .then((result) => {
              if (!active) return;
              if (result.step === 'authenticated')
                navigate(homePath(result.user), { replace: true });
              else {
                const role = selected.current;
                navigate(
                  result.step === 'onboard' && !role
                    ? '/register'
                    : '/register/google',
                  { state: { flowId: flow.flowId, role }, replace: true },
                );
              }
            })
            .catch(() => report('Google sign-in could not finish. Try again.'));
        },
      });
      sdk.renderButton(element, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        width: Math.min(400, element.clientWidth || 240),
        click_listener: () => {
          stopWaiting();
          setMessage('Waiting for your Google account selection…');
          setRetry(false);
          chooserTimer = window.setTimeout(() => {
            if (!exchanging)
              report('Google did not return a sign-in response. Try again.');
          }, 15000);
        },
      });
      setButtonReady(true);
      setMessage('');
      setRetry(false);
    }
    void initialize().catch(() => {
      if (active) console.warn('[FoodGuard auth] Google initialization failed', { stage: initializationStage });
      report('Google sign-in could not start. Try again.');
    });
    return () => {
      active = false;
      stopWaiting();
      element.replaceChildren();
    };
  }, [clientId, navigate]);
  if (!clientId) return <GoogleUnavailable signup={signup} />;
  return (
    <div className="auth-social">
      <div className="auth-divider">
        <span />
        OR CONTINUE WITH
        <span />
      </div>
      <div ref={container} className="gis-button" style={retry ? { display: 'none' } : undefined} />
      {(!buttonReady || retry) && (
        <button type="button" className="auth-google-button" disabled={!retry}
          onClick={() => window.location.reload()}>
          Continue with Google
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
