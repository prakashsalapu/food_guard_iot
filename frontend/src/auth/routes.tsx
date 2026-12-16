import { PolicyConsent } from './PolicyConsent';
﻿import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '../dashboard/Shell';
import { apiError, authApi, initializeSession } from './api';
import { useAuth } from './store';
import { homePath, isOperational } from './contracts';
import type { Role } from './contracts';
import { CheckCircle2, Clock3, MailCheck, ShieldCheck } from 'lucide-react';
import { StartupScreen } from './StartupScreen';

export function SessionBoundary({ children }: { children: React.ReactNode }) {
  const { initialized, error, reconnecting, user } = useAuth();
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [policyError, setPolicyError] = useState('');
  const { pathname } = useLocation();
  useEffect(() => {
    void initializeSession();
  }, []);
  if (user && user.role !== 'ADMIN' && user.policyAccepted === false && !['/privacy', '/terms'].includes(pathname)) return <main className="session-screen"><section className="account-card"><h1>Privacy Policy and Terms of Service</h1><PolicyConsent checked={accepted} onChange={event => setAccepted(event.target.checked)} /><p><button className="primary-button" disabled={!accepted || saving} onClick={async () => { setSaving(true); setPolicyError(''); try { await authApi.acceptPolicy(); } catch (error) { setPolicyError(apiError(error).message); } finally { setSaving(false); } }}>Continue</button></p>{policyError && <p role="alert">{policyError}</p>}<button type="button" onClick={() => void authApi.logout()}>Sign out</button></section></main>;
  // Login must remain usable during bootstrap delays/outages. LoginPage displays
  // the bootstrap error; protected routes still wait for an authenticated session.
  if (pathname === '/' || pathname === '/privacy' || pathname === '/terms' || pathname === '/login' || pathname === '/admin/login' || pathname === '/register' || pathname.startsWith('/register/')) return children;
  if (!initialized)
    return (
      <StartupScreen error={error} reconnecting={reconnecting} retry={() => void initializeSession()} />
    );
  return children;
}
export function RequireAuth() {
  const { user, initialized } = useAuth();
  const { pathname } = useLocation();
  if (!initialized) return <StartupScreen message="Restoring your session..." />;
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
  const current = useQuery({
    queryKey: ['private', 'current-user'],
    queryFn: authApi.currentUser,
    refetchOnWindowFocus: true,
    refetchInterval: 60000,
  });
  if (current.isPending)
    return (
      <StartupScreen message="Checking account access..." />
    );
  if (current.isError && !current.data)
    return (
      <StartupScreen error={apiError(current.error).message} retry={() => void current.refetch()} />
    );
  if (!user) return <Navigate to="/login" replace />;
  return <DashboardShell user={user} />;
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
      {!user.verified && (
        <p className="field-hint">
          Email verification delivery is not implemented yet. There is no resend
          action available.
        </p>
      )}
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
