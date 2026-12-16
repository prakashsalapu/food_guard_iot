import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '../dashboard/Shell';
import { apiError, authApi, initializeSession } from './api';
import { useAuth } from './store';
import { homePath, isOperational } from './contracts';
import type { Role } from './contracts';
import { CheckCircle2, Clock3, MailCheck, ShieldCheck } from 'lucide-react';

export function SessionBoundary({ children }: { children: React.ReactNode }) {
  const { initialized, loading, error } = useAuth();
  const { pathname } = useLocation();
  useEffect(() => {
    void initializeSession();
  }, []);
  // Login must remain usable during bootstrap delays/outages. LoginPage displays
  // the bootstrap error; protected routes still wait for an authenticated session.
  if (pathname === '/' || pathname === '/login') return children;
  if (!initialized)
    return (
      <main className="session-screen" aria-busy={loading}>
        <h1>FoodGuard</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="primary-button"
              onClick={() => void initializeSession()}
            >
              Retry connection
            </button>
          </>
        ) : (
          <p role="status">Restoring your session...</p>
        )}
      </main>
    );
  return children;
}
export function RequireAuth() {
  const { user, initialized } = useAuth();
  const { pathname } = useLocation();
  if (!initialized) return <p role="status">Restoring your session...</p>;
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
      <main className="session-screen">
        <p role="status">Checking account access...</p>
      </main>
    );
  if (current.isError)
    return (
      <main className="session-screen">
        <p role="alert">{apiError(current.error).message}</p>
        <button
          className="primary-button"
          onClick={() => void current.refetch()}
        >
          Retry
        </button>
      </main>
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
