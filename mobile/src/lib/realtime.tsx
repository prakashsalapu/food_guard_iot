import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { apiRoot } from './api';
import { useAuth } from './auth';
import { reconnectDelay } from './session-lifecycle';

const RealtimeContext = createContext<Socket | null>(null);
export const useRealtime = () => useContext(RealtimeContext);

export function RealtimeProvider({ children }: PropsWithChildren) {
  const { user, getAccessToken, invalidateSession, restore } = useAuth();
  const [current, setCurrent] = useState<{ socket: Socket; userId: string } | null>(null);
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let endpoint: URL;
    try { endpoint = new URL(apiRoot()); if (endpoint.protocol !== 'https:') return; }
    catch { return; }
    let stopped = false;
    let attempted: string | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let refreshAttempted = false;
    let retryDelay = 3000;
    const socket = io(endpoint.origin, { path: '/api/socket.io', transports: ['websocket'], reconnection: false, autoConnect: false, auth: callback => { attempted = getAccessToken(); callback({ accessToken: attempted }); } });
    const retryConnection = () => {
      if (retry || stopped || AppState.currentState !== 'active' || !getAccessToken()) return;
      retry = setTimeout(() => {
        retry = undefined;
        if (!stopped && AppState.currentState === 'active' && getAccessToken()) { refreshAttempted = false; socket.connect(); }
      }, reconnectDelay(retryDelay));
      retryDelay = Math.min(30000, retryDelay * 2);
    };
    socket.on('connect', () => { clearTimeout(retry); retry = undefined; retryDelay = 3000; refreshAttempted = false; setCurrent({ socket, userId }); });
    socket.on('session-replaced', () => { void invalidateSession(attempted); });
    socket.on('connect_error', error => {
      if (stopped) return;
      if (error.message === 'UNAUTHENTICATED' && !refreshAttempted) {
        refreshAttempted = true;
        const before = attempted;
        void restore().then(() => { if (!stopped && AppState.currentState === 'active' && getAccessToken()) { if (getAccessToken() !== before) socket.connect(); else retryConnection(); } }).catch(() => { if (!stopped) retryConnection(); });
      } else retryConnection();
    });
    socket.on('disconnect', () => retryConnection());
    const subscription = AppState.addEventListener('change', state => {
      clearTimeout(retry); retry = undefined;
      if (state === 'active' && !socket.connected) { refreshAttempted = false; socket.connect(); }
      else if (state !== 'active') socket.disconnect();
    });
    if (AppState.currentState === 'active') socket.connect();
    return () => { stopped = true; clearTimeout(retry); subscription.remove(); socket.removeAllListeners(); socket.disconnect(); setCurrent(previous => previous?.socket === socket ? null : previous); };
  }, [userId, getAccessToken, invalidateSession, restore]);
  return <RealtimeContext.Provider value={current && current.userId === userId ? current.socket : null}>{children}</RealtimeContext.Provider>;
}
