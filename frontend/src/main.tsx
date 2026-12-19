import React from 'react';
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
installNotificationAudio();
void registerWorker()?.catch(() => {});
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
          <OfflineNotice />
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
