import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { accountClient, refreshSession, sessionReplaced } from './api';
import { useAuth } from './store';

export function SessionMonitor() {
  const userId = useAuth(state => state.user?.id);
  useEffect(() => {
    if (!userId) return;
    const origin = import.meta.env.VITE_SOCKET_URL || new URL(accountClient.defaults.baseURL!, window.location.origin).origin;
    let token = useAuth.getState().accessToken;
    let attemptedToken = token;
    const socket = io(origin, { path: '/api/socket.io', reconnectionAttempts: 3, auth: callback => { attemptedToken = useAuth.getState().accessToken; callback({ accessToken: attemptedToken, monitor: true }); },
      transports: !import.meta.env.DEV && !import.meta.env.VITE_SOCKET_URL ? ['polling'] : ['polling', 'websocket'] });
    let stopped = false;
    let retry: number | undefined;
    let tries = 0;
    socket.on('connect', () => { token = attemptedToken; tries = 0; });
    socket.on('session-replaced', () => sessionReplaced(token));
    const reconnect = () => {
      if (stopped || useAuth.getState().user?.id !== userId || tries >= 3) return;
      window.clearTimeout(retry);
      retry = window.setTimeout(() => {
        const current = useAuth.getState().accessToken;
        const ready = current && current !== token ? Promise.resolve() : refreshSession();
        void ready.then(() => { if (!stopped && useAuth.getState().user?.id === userId) socket.connect(); }).catch(() => { if (!stopped) reconnect(); });
      }, 1000 * 2 ** tries++);
    };
    socket.on('connect_error', error => { if (error.message === 'UNAUTHENTICATED') reconnect(); });
    socket.on('disconnect', reason => { if (reason === 'io server disconnect') reconnect(); });
    const online = () => {
      if (stopped || socket.connected || useAuth.getState().user?.id !== userId) return;
      tries = 0;
      void refreshSession(true).then(() => { if (!stopped && useAuth.getState().user?.id === userId) socket.connect(); }).catch(() => { if (!stopped) reconnect(); });
    };
    window.addEventListener('online', online);
    return () => { stopped = true; window.clearTimeout(retry); window.removeEventListener('online', online); socket.disconnect(); };
  }, [userId]);
  return null;
}
