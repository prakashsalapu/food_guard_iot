import { Component, useEffect, useState, type ReactNode } from 'react';
import { WifiOff, CloudOff } from 'lucide-react';
import { useAuth } from './store';
import { lifecycle } from '../lib/lifecycle-diagnostics';

export function StartupScreen({ error, reconnecting = false, retry, message = 'Connecting to FoodGuard...', diagnosticReason = 'error-boundary-or-default' }: {
  error?: string | null; reconnecting?: boolean; retry?: () => void; message?: string; diagnosticReason?: string;
}) {
  const retryAt = useAuth(state => state.retryAt);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    lifecycle('splash-visible', { reason: diagnosticReason, error: !!error, reconnecting });
    return () => lifecycle('splash-hidden', { reason: diagnosticReason });
  }, [diagnosticReason, !!error, reconnecting]);
  useEffect(() => {
    if (!error || retryAt <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [error, retryAt]);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  return <main className="fg-startup" aria-busy={!error}>
    <section className="fg-startup-card">
      <img className="fg-startup-logo" src="/FoodGuard-splash.png?v=foodguard-20261219" width={1148} height={210} alt="FoodGuard" />
      {error ? <CloudOff className="fg-startup-muted" aria-hidden="true" /> : reconnecting ?
        <WifiOff className="fg-startup-reconnecting" aria-hidden="true" /> : <span className="fg-startup-spinner" aria-hidden="true" />}
      <p role={error ? 'alert' : 'status'}>{error || (reconnecting ? 'Connection interrupted. Reconnecting...' : message)}</p>
      {error && retry && <button type="button" disabled={remaining > 0} onClick={retry}>{remaining > 0 ? `Try again in ${remaining}s` : 'Try again'}</button>}
      {error && <a href="/login?recovery=1">Go to sign in</a>}
    </section>
  </main>;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <StartupScreen error="FoodGuard could not open this page. Please try again."
      retry={() => window.location.reload()} /> : this.props.children;
  }
}
