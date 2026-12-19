import { Component, type ReactNode } from 'react';
import { WifiOff, CloudOff } from 'lucide-react';

export function StartupScreen({ error, reconnecting = false, retry, message = 'Connecting to FoodGuard...' }: {
  error?: string | null; reconnecting?: boolean; retry?: () => void; message?: string;
}) {
  return <main className="fg-startup" aria-busy={!error}>
    <section className="fg-startup-card">
      <img className="fg-startup-logo" src="/FoodGuard-splash.png?v=foodguard-20261219" width={1148} height={210} alt="FoodGuard" />
      {error ? <CloudOff className="fg-startup-muted" aria-hidden="true" /> : reconnecting ?
        <WifiOff className="fg-startup-reconnecting" aria-hidden="true" /> : <span className="fg-startup-spinner" aria-hidden="true" />}
      <p role={error ? 'alert' : 'status'}>{error || (reconnecting ? 'Connection interrupted. Reconnecting...' : message)}</p>
      {error && <button type="button" onClick={retry}>Try again</button>}
      <a href="/">Return to home</a>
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
