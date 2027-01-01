import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import * as SecureStore from 'expo-secure-store';
import { apiRoot } from './api';
import { clearResourceOwner } from './resource-state';
import { readApiResponse } from './api-response';
import { isStoredRefreshToken } from './launch-state';
import { SessionGeneration, boundedFetch, connectionError, requestFeedback } from './session-lifecycle';
import { credentialQueue, refreshNativeSession } from './session-refresh';

type User = { id: string; role: 'DONOR' | 'ORPHANAGE' | 'VOLUNTEER' | 'ADMIN'; approval: string; verified: boolean; operational?: boolean; policyAccepted?: boolean; verificationRequired?: boolean };
export type Session = { accessToken: string; refreshToken: string; user: User };
type Context = { user: User | null; busy: boolean; error: string | null; login: (email: string, password: string) => Promise<void>; accept: (session: Session) => Promise<void>; logout: () => Promise<'revoked' | 'local-only'>; restore: () => Promise<void>; getAccessToken: () => string | null; getSessionGeneration: () => number; isCurrentSession: (id: string, generation: number) => boolean; invalidateSession: (expectedToken: string | null) => Promise<void>; request: <T>(path: string, options?: RequestInit) => Promise<T> };
const AuthContext = createContext<Context | null>(null);
const key = 'foodguard.refresh.v1';
const pushKey = 'foodguard.push.device.v1';
function canRemovePushRemotely(): boolean { try { const url = new URL(apiRoot()); return url.protocol === 'https:' && !/\.trycloudflare\.com$/i.test(url.hostname); } catch { return false; } }
async function clearPush(owner: string | null): Promise<string | null> {
  try {
    const raw = await SecureStore.getItemAsync(pushKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('owner' in value) || value.owner !== owner || !('token' in value) || typeof value.token !== 'string') return null;
    await SecureStore.deleteItemAsync(pushKey);
    return value.token;
  } catch { return null; }
}
export class NativeApiError extends Error {
  constructor(message: string, public status: number, public details: { field: string; message: string }[], public serverDate?: string | null) { super(message); }
}
export async function nativePost<T>(path: string, body: object, accessToken?: string): Promise<T> {
  const base = apiRoot();
  if (!base.startsWith('https://')) throw new Error('Secure sign-in is currently unavailable. Please try again later.');
  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try { response = await fetch(`${base}/v1/auth/native/${path}`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) }, body: JSON.stringify(body), signal: controller.signal }); }
  catch { throw new Error('Cannot connect to FoodGuard. Check your connection and try again.'); }
  finally { clearTimeout(timer); }
  if (!response.ok) {
    if (response.status === 503 && path.startsWith('google/')) throw new Error('Google sign-in is not available yet. Please use email sign-in.');
    if (response.status >= 500) throw new Error(connectionError());
    let message = requestFeedback(response.status);
    let details: { field: string; message: string }[] = [];
    try {
      const data: unknown = await response.json();
      if (data && typeof data === 'object') {
        if ('message' in data && typeof data.message === 'string') message = data.message;
        if ('details' in data && Array.isArray(data.details)) details = data.details.filter((item: unknown): item is { field: string; message: string } => !!item && typeof item === 'object' && 'field' in item && typeof item.field === 'string' && 'message' in item && typeof item.message === 'string').slice(0, 20);
      }
    } catch { /* Use generic error. */ }
    throw new NativeApiError(message, response.status, details);
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || !('data' in data)) throw new Error('Unexpected server response.');
  return data.data as T;
}
function validSession(value: Session): boolean {
  return !!value && typeof value.accessToken === 'string' && !!value.accessToken && isStoredRefreshToken(value.refreshToken) && typeof value.user?.id === 'string' && ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'].includes(value.user.role);
}
export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const access = useRef<string | null>(null);
  const actor = useRef<string | null>(null);
  const refreshing = useRef<Promise<void> | null>(null);
  const generation = useRef(new SessionGeneration());
  const signedOut = useRef(false);
  const commitSession = useCallback(async (session: Session, expected: number, persist = true) => {
    if (!validSession(session)) throw new Error('Unexpected session response.');
    const work = credentialQueue.current.catch(() => {}).then(async () => {
      if (!generation.current.isCurrent(expected)) return;
      if (persist) await SecureStore.setItemAsync(key, session.refreshToken);
      if (!generation.current.isCurrent(expected)) return;
      if (actor.current && actor.current !== session.user.id) clearResourceOwner(actor.current);
      actor.current = session.user.id; access.current = session.accessToken; setUser(session.user); setError(null);
    });
    credentialQueue.current = work;
    await work;
  }, []);
  const accept = useCallback(async (session: Session) => {
    if (!validSession(session)) throw new Error('Unexpected session response.');
    generation.current.advance(); signedOut.current = false; setBusy(false);
    await commitSession(session, generation.current.current());
  }, [commitSession]);
  const getAccessToken = useCallback(() => access.current, []);
  const getSessionGeneration = useCallback(() => generation.current.current(), []);
  const isCurrentSession = useCallback((id: string, expected: number) => generation.current.isCurrent(expected) && actor.current === id && !!access.current && !signedOut.current, []);
  const invalidateSession = useCallback(async (expectedToken: string | null) => {
    if (!expectedToken) return;
    const work = credentialQueue.current.catch(() => {}).then(async () => {
      if (access.current !== expectedToken) return;
      generation.current.advance(); signedOut.current = true;
      const previousOwner = actor.current;
      clearResourceOwner(actor.current); actor.current = null; access.current = null; setUser(null);
      await Promise.all([SecureStore.deleteItemAsync(key), clearPush(previousOwner)]);
    });
    credentialQueue.current = work;
    await work;
  }, []);
  const restore = useCallback(async () => {
    if (signedOut.current) return;
    if (refreshing.current) return refreshing.current;
    const expected = generation.current.current();
    const work = (async () => {
      if (!actor.current) setBusy(true); setError(null);
      try {
        const token = await SecureStore.getItemAsync(key);
        if (!generation.current.isCurrent(expected) || !token) return;
        if (!isStoredRefreshToken(token)) {
          const cleanup = credentialQueue.current.catch(() => {}).then(async () => {
            if (!generation.current.isCurrent(expected)) return;
            await SecureStore.deleteItemAsync(key); actor.current = null; access.current = null; setUser(null);
          });
          credentialQueue.current = cleanup; await cleanup; return;
        }
        const session = await refreshNativeSession();
        if (!generation.current.isCurrent(expected)) {
          if (signedOut.current && validSession(session)) void nativePost<void>('logout', { refreshToken: session.refreshToken }, session.accessToken).catch(() => {});
          return;
        }
        // The shared refresh already persisted its rotation. A background task
        // may have rotated again before this foreground commit reaches the queue.
        await commitSession(session, expected, false);
      } catch (e) {
        if (!generation.current.isCurrent(expected)) return;
        const status = (e as { status?: number }).status;
        if (status === 401 || status === 403) {
          const cleanup = credentialQueue.current.catch(() => {}).then(async () => {
            if (!generation.current.isCurrent(expected)) return;
            const previousOwner = actor.current;
            clearResourceOwner(previousOwner);
            await SecureStore.deleteItemAsync(key); await clearPush(previousOwner); actor.current = null; access.current = null; setUser(null);
          });
          credentialQueue.current = cleanup; await cleanup;
        } else setError(e instanceof Error ? e.message : 'Could not restore your session. Check your connection and try again.');
      } finally { if (generation.current.isCurrent(expected)) setBusy(false); }
    })();
    refreshing.current = work;
    try { await work; } finally { if (refreshing.current === work) refreshing.current = null; }
  }, [commitSession]);
  useEffect(() => { void restore(); }, [restore]);
  const login = useCallback(async (email: string, password: string) => {
    const expected = generation.current.current();
    const session = await nativePost<Session>('login', { email, password });
    if (!generation.current.isCurrent(expected)) throw new Error('Sign-in was cancelled.');
    if (!validSession(session)) throw new Error('Unexpected session response.');
    generation.current.advance(); signedOut.current = false; setBusy(false);
    await commitSession(session, generation.current.current());
  }, [commitSession]);
  const logout = useCallback(async (): Promise<'revoked' | 'local-only'> => {
    const tokenForRevocation = access.current;
    const previousOwner = actor.current;
    generation.current.advance(); signedOut.current = true;
    refreshing.current = null;
    actor.current = null; access.current = null; setUser(null); setError(null); setBusy(false);
    clearResourceOwner(previousOwner);
    void import('./native-google').then(module => module.clearNativeGoogleSession()).catch(() => {});
    void import('expo-notifications').then(module => module.dismissAllNotificationsAsync()).catch(() => {});
    let refreshToken: string | null = null;
    let pushToken: string | null = null;
    const work = credentialQueue.current.catch(() => {}).then(async () => {
      try { refreshToken = await SecureStore.getItemAsync(key); } catch { refreshToken = null; }
      await SecureStore.deleteItemAsync(key);
      pushToken = await clearPush(previousOwner);
    });
    credentialQueue.current = work;
    await work;
    if (pushToken && tokenForRevocation && canRemovePushRemotely()) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      void fetch(`${apiRoot()}/v1/notifications/devices`, { method: 'DELETE', credentials: 'omit', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenForRevocation}` }, body: JSON.stringify({ token: pushToken }), signal: controller.signal }).catch(() => {}).finally(() => clearTimeout(timer));
    }
    if (!refreshToken || !tokenForRevocation) return 'local-only';
    try { await nativePost<void>('logout', { refreshToken }, tokenForRevocation); return 'revoked'; }
    catch { return 'local-only'; }
  }, []);
  const request = useCallback(async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
    if (!path.startsWith('/v1/') || path.startsWith('//') || path.includes('..') || path.includes('\\')) throw new Error('Invalid request.');
    const base = apiRoot();
    if (!base.startsWith('https://')) throw new Error('Secure connection is unavailable.');
    const send = async (token: string) => boundedFetch(`${base}${path}`, { ...options, credentials: 'omit', headers: { Accept: 'application/json', ...options.headers, Authorization: `Bearer ${token}` } });
    if (!access.current) throw new NativeApiError('Please sign in again.', 401, []);
    const owner = actor.current;
    const expected = generation.current.current();
    const assertCurrent = () => { if (!generation.current.isCurrent(expected) || actor.current !== owner) throw new Error('Session changed.'); };
    const original = access.current;
    let sentToken = original;
    let response: Response;
    try { response = await send(original); } catch (e) { if (options.signal?.aborted) throw e; throw new Error(connectionError()); }
    assertCurrent();
    if (response.status === 401) {
      if (actor.current !== owner) throw new Error("Account changed.");
      if (original === access.current) await restore();
      assertCurrent();
      if (!access.current || actor.current !== owner) throw new NativeApiError('Please sign in again.', 401, []);
      if (original === access.current) throw new Error('Could not restore your session. Check your connection and try again.');
      sentToken = access.current;
      try { response = await send(sentToken); } catch (e) { if (options.signal?.aborted) throw e; throw new Error(connectionError()); }
      assertCurrent();
    }
    if (response.status === 401) {
      await invalidateSession(sentToken);
      throw new NativeApiError('Please sign in again.', 401, []);
    }
    if (!response.ok) {
      let message = requestFeedback(response.status);
      if (response.status < 500) try { const body: unknown = await response.json(); if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string') message = body.message; } catch { /* retain generic message */ }
      throw new NativeApiError(message, response.status, [], response.headers.get('date'));
    }
    assertCurrent();
    if ((path.startsWith('/v1/photos/') || path.startsWith('/v1/me/profile/image')) && response.headers.get('content-type')?.startsWith('image/')) {
      const blob = await response.blob();
      return await new Promise<T>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => { try { assertCurrent(); resolve(reader.result as T); } catch (e) { reject(e); } };
        reader.onerror = () => reject(new Error('Photo could not be displayed.'));
        reader.readAsDataURL(blob);
      });
    }
    const result = await readApiResponse<T>(response);
    assertCurrent();
    return result;
  }, [restore, invalidateSession]);
  const value = useMemo(() => ({ user, busy, error, login, accept, logout, restore, getAccessToken, getSessionGeneration, isCurrentSession, invalidateSession, request }), [user, busy, error, login, accept, logout, restore, getAccessToken, getSessionGeneration, isCurrentSession, invalidateSession, request]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error('Missing AuthProvider'); return context; }
