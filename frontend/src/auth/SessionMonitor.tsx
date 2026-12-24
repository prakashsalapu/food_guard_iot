import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { accountClient, refreshSession, sessionReplaced } from './api';
import { useAuth } from './store';
import { isOperational } from './contracts';
import { lifecycle } from '../lib/lifecycle-diagnostics';

const SocketContext = createContext<Socket | null>(null);
export const useSessionSocket = () => useContext(SocketContext);

export function SessionMonitor({ children }: { children?: ReactNode }) {
  const userId = useAuth(state => state.user?.id);
  const operational = useAuth(state => !!state.user && (state.user.verified || state.user.verificationRequired === false) &&
    (state.user.role === 'ADMIN' || state.user.policyAccepted !== false) && isOperational(state.user));
  const [activeSocket, setActiveSocket] = useState<{ socket: Socket; userId: string; operational: boolean } | null>(null);
  useEffect(() => {
    if (!userId || (import.meta.env.DEV && import.meta.env.VITE_REALTIME_ENABLED === 'false')) return;
    const origin = new URL(import.meta.env.VITE_SOCKET_URL || accountClient.defaults.baseURL!, window.location.origin).origin;
    let token = useAuth.getState().accessToken;
    let attemptedToken = token;
    const socket = io(origin, { path: '/api/socket.io', auth: callback => { attemptedToken = useAuth.getState().accessToken; callback({ accessToken: attemptedToken, monitor: !operational }); },
      transports: !import.meta.env.DEV && !import.meta.env.VITE_SOCKET_URL ? ['polling'] : ['polling', 'websocket'] });
    setActiveSocket({ socket, userId, operational });
    let stopped = false;
    let retry: number | undefined;
    let tries = 0;
    let refreshedAfterRejection = false;
    lifecycle('socket-created');
    socket.on('connect', () => { lifecycle('socket-connected'); token = attemptedToken; tries = 0; refreshedAfterRejection = false; });
    socket.on('session-replaced', () => sessionReplaced(token));
    const reconnect = (authenticate = false) => {
      if (stopped || useAuth.getState().user?.id !== userId) return;
      if (authenticate && refreshedAfterRejection && useAuth.getState().accessToken === attemptedToken) return;
      lifecycle('socket-retry-scheduled', { authenticate });
      window.clearTimeout(retry);
      retry = window.setTimeout(() => {
        const current = useAuth.getState().accessToken;
        const needsRefresh = authenticate && (!current || current === attemptedToken);
        if (needsRefresh) refreshedAfterRejection = true;
        const ready = needsRefresh ? refreshSession() : Promise.resolve();
        void ready.then(() => { if (!stopped && useAuth.getState().user?.id === userId) socket.connect(); }).catch(() => {});
      }, Math.min(30000, 1000 * 2 ** Math.min(tries++, 5)));
    };
    socket.on('connect_error', error => {
      lifecycle('socket-connect-error', { kind: error.message === 'UNAUTHENTICATED' ? 'authentication' : error.message === 'TEMPORARILY_UNAVAILABLE' ? 'unavailable' : 'transport' });
      if (error.message === 'UNAUTHENTICATED') reconnect(true);
      else if (error.message === 'TEMPORARILY_UNAVAILABLE') reconnect();
    });
    socket.on('disconnect', reason => { lifecycle('socket-disconnected', { kind: reason === 'io server disconnect' ? 'server' : reason === 'io client disconnect' ? 'client' : 'transport' }); if (reason === 'io server disconnect') reconnect(); });
    const online = () => {
      if (stopped || socket.connected || useAuth.getState().user?.id !== userId) return;
      tries = 0;
      // Try the current credential first; the authentication-error handler
      // performs a coordinated refresh if the server rejects it.
      socket.connect();
    };
    window.addEventListener('online', online);
    return () => { lifecycle('socket-disposed'); stopped = true; window.clearTimeout(retry); window.removeEventListener('online', online); socket.disconnect(); setActiveSocket(current => current?.socket === socket ? null : current); };
  }, [userId, operational]);
  const shared = activeSocket?.userId === userId && activeSocket?.operational === operational ? activeSocket.socket : null;
  return <SocketContext.Provider value={shared}>{children}</SocketContext.Provider>;
}
