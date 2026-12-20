import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { accountClient, refreshSession, sessionReplaced } from './api';
import { useAuth } from './store';
import { isOperational } from './contracts';

const SocketContext = createContext<Socket | null>(null);
export const useSessionSocket = () => useContext(SocketContext);

export function SessionMonitor({ children }: { children?: ReactNode }) {
  const userId = useAuth(state => state.user?.id);
  const operational = useAuth(state => !!state.user && state.user.verified &&
    (state.user.role === 'ADMIN' || state.user.policyAccepted !== false) && isOperational(state.user));
  const [activeSocket, setActiveSocket] = useState<{ socket: Socket; userId: string; operational: boolean } | null>(null);
  useEffect(() => {
    if (!userId || (import.meta.env.DEV && import.meta.env.VITE_REALTIME_ENABLED === 'false')) return;
    const origin = new URL(import.meta.env.VITE_SOCKET_URL || accountClient.defaults.baseURL!, window.location.origin).origin;
    let token = useAuth.getState().accessToken;
    let attemptedToken = token;
    const socket = io(origin, { path: '/api/socket.io', reconnectionAttempts: 3, auth: callback => { attemptedToken = useAuth.getState().accessToken; callback({ accessToken: attemptedToken, monitor: !operational }); },
      transports: !import.meta.env.DEV && !import.meta.env.VITE_SOCKET_URL ? ['polling'] : ['polling', 'websocket'] });
    setActiveSocket({ socket, userId, operational });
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
    socket.on('connect_error', error => {
      if (error.message === 'UNAUTHENTICATED') reconnect();
      else if (error.message === 'TEMPORARILY_UNAVAILABLE' && !stopped && tries < 3) {
        window.clearTimeout(retry);
        retry = window.setTimeout(() => { if (!stopped) socket.connect(); }, 1000 * 2 ** tries++);
      }
    });
    socket.on('disconnect', reason => { if (reason === 'io server disconnect') reconnect(); });
    const online = () => {
      if (stopped || socket.connected || useAuth.getState().user?.id !== userId) return;
      tries = 0;
      // Try the current credential first; the authentication-error handler
      // performs a coordinated refresh if the server rejects it.
      socket.connect();
    };
    window.addEventListener('online', online);
    return () => { stopped = true; window.clearTimeout(retry); window.removeEventListener('online', online); socket.disconnect(); setActiveSocket(current => current?.socket === socket ? null : current); };
  }, [userId, operational]);
  const shared = activeSocket?.userId === userId && activeSocket?.operational === operational ? activeSocket.socket : null;
  return <SocketContext.Provider value={shared}>{children}</SocketContext.Provider>;
}
