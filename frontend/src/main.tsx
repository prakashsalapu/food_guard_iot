import React from 'react';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/query-client';
import App from './App';
import { AppErrorBoundary } from './auth/StartupScreen';
import './index.css';
import { registerWorker } from './pwa/push';
import { OfflineNotice } from './pwa/Settings';
import { installNotificationAudio } from './pwa/notification-sound';
import { startLifecycleDiagnostics } from './lib/lifecycle-diagnostics';
import { useAuth } from './auth/store';
import { lifecycle } from './lib/lifecycle-diagnostics';
import { ThemeProvider } from './theme/ThemeProvider';
import './theme/theme.css';
startLifecycleDiagnostics();
if (import.meta.env.DEV) {
  useAuth.subscribe((state, previous) => {
    const snapshot = (value: typeof state) => ({ initialized: value.initialized, authenticated: !!value.user,
      loading: value.loading, reconnecting: value.reconnecting, error: !!value.error, recoveryError: !!value.recoveryError });
    const next = snapshot(state);
    if (JSON.stringify(next) !== JSON.stringify(snapshot(previous))) lifecycle('auth-state', next);
  });
}
installNotificationAudio();
void registerWorker()?.catch(() => {});
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <ThemeProvider><QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
          <OfflineNotice />
        </BrowserRouter>
      </QueryClientProvider></ThemeProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
