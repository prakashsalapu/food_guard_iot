import { VolunteerGPSProvider } from '../volunteer/VolunteerGPS';
import { PolicyConsent } from './PolicyConsent';
import { lazy, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';

import { apiError, authApi, initializeSession, refreshSession, replacedMessage } from './api';
import { useAuth } from './store';
import { homePath, isOperational } from './contracts';
import type { Role } from './contracts';
import { CheckCircle2, Clock3, HeartHandshake, MailCheck, ShieldAlert, ShieldCheck } from 'lucide-react';
import { StartupScreen } from './StartupScreen';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { SessionMonitor } from './SessionMonitor';
import { usableData } from '../lib/query-client';

const DashboardShell = lazy(() => import('../dashboard/Shell').then(module => ({ default: module.DashboardShell })));

const installedDisplayModes = ['standalone', 'minimal-ui'];
function isStandalone() {
  return installedDisplayModes.some(mode => window.matchMedia(`(display-mode: ${mode})`).matches) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

// Reuse the cookie-based session initializer, including its in-flight request guard.
export function AppEntry() {
  const { user, initialized, error, reconnecting } = useAuth();
  useEffect(() => {
    if (initialized) return;
    void initializeSession();
  }, [initialized]);
  if (!initialized) return <StartupScreen diagnosticReason="app-entry-session" message="Restoring your session..." error={error} reconnecting={reconnecting} retry={() => void initializeSession(true)} />;
  return <Navigate to={user ? homePath(user) : '/login'} replace />;
}

// Browser landing pages remain public; installed launches restore before routing.
export function SessionBoundary({ children }: { children: React.ReactNode }) {
  const { pathname, search } = useLocation();
  const recovery = pathname === '/login' && new URLSearchParams(search).get('recovery') === '1';
  const { initialized, error, reconnecting } = useAuth();
  const [standalone, setStandalone] = useState(isStandalone);
  useEffect(() => {
    const modes = installedDisplayModes.map(mode => window.matchMedia(`(display-mode: ${mode})`));
    const update = () => setStandalone(isStandalone());
    modes.forEach(mode => mode.addEventListener('change', update));
    window.addEventListener('pageshow', update);
    update();
    return () => {
      modes.forEach(mode => mode.removeEventListener('change', update));
      window.removeEventListener('pageshow', update);
    };
  }, []);
  const authPage = pathname === '/login' || pathname === '/admin/login' || pathname === '/register' || pathname.startsWith('/register/');
  useEffect(() => {
    if (authPage && !recovery) void initializeSession();
  }, [authPage, recovery]);
  if (error === replacedMessage && pathname !== '/login' && pathname !== '/admin/login')
    return <Navigate to={pathname.startsWith('/admin/') ? '/admin/login' : '/login'} replace />;
  if (error === replacedMessage) return <main className="session-ended" role="alert">
    <section className="session-ended-card" aria-labelledby="session-ended-title">
      <div className="session-ended-brand"><HeartHandshake aria-hidden="true" size={36} /><strong>FoodGuard<span>.</span></strong></div>
      <div className="session-ended-icon"><ShieldAlert aria-hidden="true" size={36} /></div>
      <h1 id="session-ended-title">Session ended</h1>
      <p>Your account was signed in on another device.<br />For your security, this session has been ended.</p>
      <Link className="session-ended-action" to={pathname === '/admin/login' ? '/admin/login' : '/login'} onClick={() => useAuth.setState({ error: null })}>Sign in again</Link>
    </section>
  </main>;
  // Older installations can retain their original start_url of "/".
  if (standalone && pathname === '/') return <AppEntry />;
  if (standalone && authPage && !initialized && !recovery) return <StartupScreen diagnosticReason="standalone-auth-session" message="Restoring your session..." error={error} reconnecting={reconnecting} retry={() => void initializeSession(true)} />;
  return <SessionMonitor>{children}</SessionMonitor>;
}
export function RequireAuth() {
  const { user, initialized, error, reconnecting } = useAuth();
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const { pathname } = useLocation();
  useEffect(() => {
    if (initialized) return;
    void initializeSession();
  }, [initialized]);
  if (!initialized) return <StartupScreen diagnosticReason="protected-route-session" message="Restoring your session..." error={error} reconnecting={reconnecting} retry={() => void initializeSession(true)} />;
  if (user && user.role !== 'ADMIN' && user.policyAccepted === false) return <main className="session-screen"><section className="account-card"><h1>Privacy Policy and Terms of Service</h1><PolicyConsent checked={accepted} onChange={event => setAccepted(event.target.checked)} /><p><button className="primary-button" disabled={!accepted || saving} onClick={async () => { setSaving(true); setPolicyError(''); try { await authApi.acceptPolicy(); } catch (error) { setPolicyError(apiError(error).message); } finally { setSaving(false); } }}>Continue</button></p>{policyError && <p role="alert">{policyError}</p>}<button type="button" onClick={() => void authApi.logout()}>Sign out</button></section></main>;
  if (user && !user.verified && user.verificationRequired !== false) return <EmailVerificationBanner />;
  return user ? <Outlet /> : <Navigate to={pathname.startsWith('/admin/') ? '/admin/login' : '/login'} replace />;
}
export function RequireRole({ role }: { role: Role }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to="/unauthorized" replace />;
  if (!isOperational(user)) return <Navigate to="/account/status" replace />;
  return <Outlet />;
}
export function AccountLayout() {
  const user = useAuth((state) => state.user);
  const recoveryError = useAuth(state => state.recoveryError);
  const loading = useAuth(state => state.loading);
  const current = useQuery({
    queryKey: ['private', 'current-user', user?.id],
    initialData: user ?? undefined,
    staleTime: 60000,
    queryFn: authApi.currentUser,
    enabled: !recoveryError,
    networkMode: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 60000,
  });
  if (current.isPending)
    return (
      <StartupScreen diagnosticReason="account-access-pending" message="Checking account access..." />
    );
  if (current.isError && !usableData(current))
    return (
      <StartupScreen diagnosticReason="account-access-error" error={apiError(current.error).message} retry={() => void current.refetch()} />
    );
  if (!user) return <Navigate to="/login" replace />;
  return <VolunteerGPSProvider userId={user.role === 'VOLUNTEER' && isOperational(user) ? user.id : undefined}><DashboardShell user={user} recovery={recoveryError ? {
    message: recoveryError,
    loading,
    retry: () => {
      useAuth.setState({ loading: true });
      void refreshSession(true).catch(() => {}).finally(() => useAuth.setState({ loading: false }));
    },
  } : current.isError ? {
    message: `Account access could not be refreshed: ${apiError(current.error).message}`,
    loading: current.isFetching,
    retry: () => { void current.refetch(); },
  } : undefined} /></VolunteerGPSProvider>;
}
export function AccountStatusPage() {
  const user = useAuth((state) => state.user);
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  if (!user) return <Navigate to="/login" replace />;
  if (isOperational(user)) return <Navigate to={homePath(user)} replace />;
  return (
    <section className="account-card fg-approval-card">
      <div className="fg-approval-art" aria-hidden="true"><ShieldCheck size={64} strokeWidth={1.5} /><span><MailCheck size={24} /></span></div>
      <p className="eyebrow">Account status</p>
      <h1>
        {user.approval === 'SUSPENDED'
          ? 'Account suspended'
          : 'Email verification pending'}
      </h1>
      <ul className="fg-approval-steps">
        <li>{user.verified ? <CheckCircle2 /> : <Clock3 />} Email: {user.verified ? 'Verified' : 'Verification pending'}</li>
      </ul>
      <p>
        This account cannot access its dashboard. Check its status or contact an administrator.
      </p>
      <button
        className="primary-button"
        disabled={checking}
        onClick={async () => {
          setChecking(true);
          setError(undefined);
          try {
            await authApi.currentUser();
          } catch (error) {
            setError(apiError(error).message);
          } finally {
            setChecking(false);
          }
        }}
      >
        {checking ? 'Checking...' : 'Check account status'}
      </button>
      {error && <p role="alert">{error}</p>}
      <div className="fg-approval-actions"><Link to="/account/profile/edit">Edit profile</Link><button type="button" onClick={() => { void authApi.logout().catch((err: unknown) => setError(apiError(err).message)); }}>Sign out</button></div>
    </section>
  );
}
export function UnauthorizedPage() {
  const user = useAuth((state) => state.user);
  return (
    <main className="session-screen">
      <h1>Access unavailable</h1>
      <p>Your account does not have permission to view this page.</p>
      <Link to={user ? homePath(user) : '/login'}>
        Return to {user ? 'your account' : 'sign in'}
      </Link>
    </main>
  );
}
