import { useEffect, type PropsWithChildren } from 'react';
import { AppState, Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { apiRoot } from './api';
import { useAuth } from './auth';

const key = 'foodguard.push.device.v1';
type StoredToken = { owner: string; token: string };

/** Refresh only a registration explicitly enabled for this account. */
export function PushTokenSync({ children }: PropsWithChildren) {
  const { user, request, getSessionGeneration, isCurrentSession } = useAuth();
  const owner = user?.id;
  const role = user?.role;
  useEffect(() => {
    if (!owner || Platform.OS !== 'android' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    try {
      const url = new URL(apiRoot());
      if (url.protocol !== 'https:' || (role === 'ADMIN' && /\.trycloudflare\.com$/i.test(url.hostname))) return;
    } catch { return; }
    const generation = getSessionGeneration();
    let active = true;
    let pending = false;
    let subscription: { remove: () => void } | undefined;
    let appState: { remove: () => void } | undefined;
    const start = async () => {
      const raw = await SecureStore.getItemAsync(key);
      if (!active || !raw) return;
      let saved: StoredToken;
      try { saved = JSON.parse(raw) as StoredToken; } catch { return; }
      if (saved.owner !== owner || typeof saved.token !== 'string') return;
      const notifications = await import('expo-notifications');
      if (!active) return;
      const synchronize = async (token: unknown) => {
        if (!active || pending || typeof token !== 'string' || token.length < 20 || token === saved.token || !isCurrentSession(owner, generation)) return;
        pending = true;
        try {
          await request('/v1/notifications/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
          if (!active || !isCurrentSession(owner, generation)) return;
          const current = await SecureStore.getItemAsync(key);
          if (!active || !isCurrentSession(owner, generation) || current !== JSON.stringify(saved)) return;
          const next = { owner, token };
          await SecureStore.setItemAsync(key, JSON.stringify(next));
          if (!active || !isCurrentSession(owner, generation)) {
            if (await SecureStore.getItemAsync(key) === JSON.stringify(next)) await SecureStore.deleteItemAsync(key);
            return;
          }
          saved = next;
        } catch { /* Keep the prior registration and retry on a later token or foreground event. */ }
        finally { pending = false; }
      };
      const check = () => { void notifications.getDevicePushTokenAsync().then(token => synchronize(token.data)).catch(() => {}); };
      subscription = notifications.addPushTokenListener(token => { void synchronize(token.data); });
      appState = AppState.addEventListener('change', state => { if (state === 'active') check(); });
      check();
    };
    void start().catch(() => {});
    return () => { active = false; subscription?.remove(); appState?.remove(); };
  }, [owner, role, request, getSessionGeneration, isCurrentSession]);
  return children;
}
