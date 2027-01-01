import * as SecureStore from 'expo-secure-store';
import { nativePost, type Session } from './auth';
import { isStoredRefreshToken } from './launch-state';

const key = 'foodguard.refresh.v1';
let pending: Promise<Session> | undefined;
export const credentialQueue = { current: Promise.resolve() as Promise<void> };
/** One refresh rotation shared by foreground requests and the location task. */
export async function refreshNativeSession(): Promise<Session> {
  if (pending) return pending;
  const work = (async () => {
    const token = await SecureStore.getItemAsync(key);
    if (!token || !isStoredRefreshToken(token)) throw new Error('Session unavailable.');
    const session = await nativePost<Session>('refresh', { refreshToken: token });
    if (!session?.accessToken || !isStoredRefreshToken(session.refreshToken) || !session.user?.id) throw new Error('Invalid refreshed session.');
    // Logout/account changes remove or replace this credential while the request is in flight.
    const commit = credentialQueue.current.catch(() => {}).then(async () => {
      if (await SecureStore.getItemAsync(key) !== token) throw new Error('Session changed.');
      await SecureStore.setItemAsync(key, session.refreshToken);
    });
    credentialQueue.current = commit.catch(() => {});
    await commit;
    return session;
  })();
  pending = work;
  try { return await work; } finally { if (pending === work) pending = undefined; }
}
