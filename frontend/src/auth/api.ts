import axios, { AxiosError, AxiosHeaders } from 'axios';
import { z } from 'zod';
import { api } from '../lib/api';
import { queryClient } from '../lib/query-client';
import { acceptSession, clearSession, useAuth } from './store';
import { lifecycle } from '../lib/lifecycle-diagnostics';
import {
  loginSchema,
  passwordChangeSchema,
  profileSchema,
  profileUpdateSchema,
  registrationSchema,
  sessionResultSchema,
  sessionsSchema,
  userSchema,
} from './contracts';
import type {
  LoginInput,
  PasswordInput,
  ProfileInput,
  RegistrationInput,
} from './contracts';

// VITE_API_URL is the existing API root (/api); accept an explicitly versioned root too.
const root = String(api.defaults.baseURL)
  .replace(/\/+$/, '')
  .replace(/\/v1$/, '');
export const authTransport = axios.create({
  baseURL: `${root}/v1`,
  timeout: 30000,
  withCredentials: true,
});
export const accountClient = axios.create({
  baseURL: `${root}/v1`,
  // Operational transactions can run for 30s. Keep the client connected long
  // enough to receive their result rather than report a committed write as failed.
  timeout: 35000,
  withCredentials: true,
});
// Development-only timings contain fixed categories only; request URLs and bodies stay in memory.
if (import.meta.env.DEV) {
  const pending = new Map<string, number>();
  const requests = new WeakMap<object, { key: string; start: number; duplicate: boolean; category: string }>();
  for (const transport of [authTransport, accountClient]) {
    transport.interceptors.request.use(config => {
      const path = config.url ?? '';
      let params = '';
      try { params = JSON.stringify(config.params ?? ''); } catch { params = ''; }
      const key = `${config.method ?? 'get'}:${path}:${params}`;
      const count = pending.get(key) ?? 0;
      pending.set(key, count + 1);
      const category = /\/deliveries\/[^/]+\/location$/.test(path) ? 'gps' : /\/deliveries\/[^/]+\/route$/.test(path) ? 'route' : /\/(?:photos|profile-image)(?:\/|$)|\/profile\/image$/.test(path) ? 'image' : 'other';
      requests.set(config, { key, start: performance.now(), duplicate: count > 0, category });
      return config;
    });
    const finish = (config: object | undefined, status: number) => {
      if (!config) return;
      const item = requests.get(config);
      if (!item) return;
      requests.delete(config);
      const count = (pending.get(item.key) ?? 1) - 1;
      if (count) pending.set(item.key, count); else pending.delete(item.key);
      lifecycle('api-request', { category: item.category, duplicate: item.duplicate, status, durationMs: Math.round(performance.now() - item.start) });
    };
    transport.interceptors.response.use(response => { finish(response.config, response.status); return response; }, error => { if (axios.isAxiosError(error)) finish(error.config, error.response?.status ?? 0); return Promise.reject(error); });
  }
}
const errorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z
    .array(z.object({ field: z.string(), message: z.string() }))
    .optional(),
});
class UnsupportedSessionContext extends Error {}
class MissingSession extends Error {}
export function apiError(error: unknown) {
  if (error instanceof UnsupportedSessionContext)
    return {
      code: 'BROWSER_UNSUPPORTED',
      message: error.message,
      details: undefined,
    };
  if (error instanceof z.ZodError)
    return {
      code: 'INVALID_RESPONSE',
      message: 'The service returned an unexpected response. Please try again.',
      details: undefined,
    };
  const body = errorSchema.safeParse(
    axios.isAxiosError(error) ? error.response?.data : undefined,
  );
  if (body.success) return body.data;
  if (axios.isAxiosError(error)) {
    if (['ETIMEDOUT', 'ECONNABORTED'].includes(error.code ?? ''))
      return { code: 'TIMEOUT', message: 'FoodGuard took too long to respond. Please try again.', details: undefined };
    if (!error.response)
      return { code: 'CONNECTION_FAILED', message: 'Cannot connect to FoodGuard. Check your connection and try again.', details: undefined };
    return { code: 'HTTP_ERROR', message: `FoodGuard returned an error (HTTP ${error.response.status}). Please try again.`, details: undefined };
  }
  return { code: 'UNAVAILABLE', message: 'The request could not be completed. Please try again.', details: undefined };
}
function diagnoseAuthFailure(stage: string, error: unknown) {
  console.warn('[FoodGuard auth]', stage, {
    kind: axios.isAxiosError(error) ? 'http' : error instanceof z.ZodError ? 'validation' : 'browser',
    status: axios.isAxiosError(error) ? error.response?.status ?? null : null,
    code: axios.isAxiosError(error) && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(error.code ?? '') ? error.code : undefined,
  });
}
function isExpired(error: unknown) {
  return error instanceof MissingSession || (axios.isAxiosError(error) && error.response?.status === 401);
}
export const replacedMessage = 'Your account was signed in on another device. For your security, this session has been ended.';
function isReplaced(error: unknown) {
  return axios.isAxiosError(error) && error.response?.data?.code === 'SESSION_REPLACED';
}
let epoch = 0;
let refreshing: Promise<void> | null = null;
let initializing: Promise<void> | null = null;
let confirmingSession: Promise<boolean> | null = null;
let refreshFailure: unknown;
const retryStorageKey = 'foodguard-refresh-retry-at';
function storedRetryAt() {
  try { return Number(localStorage.getItem(retryStorageKey)) || 0; } catch { return 0; }
}
function blockRefresh(error: unknown) {
  refreshFailure = error;
  if (useAuth.getState().user) useAuth.setState({ recoveryError: apiError(error).message });
  if (axios.isAxiosError(error) && error.response?.status === 429) {
    const value = String(error.response.headers['retry-after'] ?? '').trim();
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    const retryAt = Date.now() + (Number.isFinite(delay) && delay >= 0 ? Math.max(1000, delay) : 60000);
    useAuth.setState({ retryAt });
    try { localStorage.setItem(retryStorageKey, String(retryAt)); } catch { /* Storage can be unavailable. */ }
    channel?.postMessage({ type: 'refresh-blocked', retryAt });
  }
}
function checkRefreshAllowed(retry: boolean) {
  if (!useAuth.getState().recoveryError && !useAuth.getState().error) refreshFailure = undefined;
  const retryAt = Math.max(useAuth.getState().retryAt, storedRetryAt());
  useAuth.setState({ retryAt });
  if (retryAt > Date.now()) throw new Error('Session recovery is temporarily limited. Wait for the countdown, then try again.');
  if (refreshFailure && !retry) throw refreshFailure;
  refreshFailure = undefined;
}
function confirmMissingSession(): Promise<boolean> {
  if (!confirmingSession) {
    confirmingSession = cookieLock(() => authTransport.get('/auth/csrf', { timeout: 10000 }))
      .then(response => response.status === 204)
      .finally(() => { confirmingSession = null; });
  }
  return confirmingSession;
}
// Web Locks serialize rotating-cookie commands across tabs. Refresh tokens stay HttpOnly.
async function cookieLock<T>(action: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    let acquired = false;
    try {
      return await navigator.locks.request('foodguard-auth-cookie', { signal: controller.signal }, async () => {
        acquired = true;
        clearTimeout(timer);
        return action();
      });
    } catch (error) {
      if (!acquired) console.warn('[FoodGuard auth] Browser session lock failed before request', {
        reason: error instanceof DOMException && ['AbortError', 'SecurityError', 'NotSupportedError'].includes(error.name) ? error.name : 'other',
      });
      if (!acquired && error instanceof DOMException && error.name === 'SecurityError') {
        throw new UnsupportedSessionContext(
          'Your browser blocked secure session storage. Allow site data for localhost, then reload and try again.',
        );
      }
      if (!acquired && error instanceof DOMException && error.name === 'NotSupportedError') {
        throw new UnsupportedSessionContext(
          'Your browser cannot provide secure session locking. Use an up-to-date browser on HTTPS or localhost.',
        );
      }
      throw error;
    } finally { clearTimeout(timer); }
  }
  // Do not silently drop cross-tab serialization on insecure or unsupported browsers.
  console.warn('[FoodGuard auth] Browser session lock unavailable');
  throw new UnsupportedSessionContext(
    'Use an up-to-date browser on HTTPS or localhost to access secure sessions.',
  );
}
const channel =
  typeof window !== 'undefined' && typeof window.BroadcastChannel !== 'undefined'
    ? new window.BroadcastChannel('foodguard-session')
    : null;
let peerSession: z.infer<typeof sessionResultSchema> | null = null;
// Only live, same-origin contexts share short-lived access state in memory.
// A fresh CSRF read under the cookie lock must match before a peer result is used.
function publishSession() {
  const result = sessionResultSchema.safeParse(useAuth.getState());
  if (result.success) channel?.postMessage({ type: 'session', session: result.data });
}
function usablePeerSession(csrfToken: string) {
  if (!peerSession || peerSession.csrfToken !== csrfToken || peerSession.accessToken === useAuth.getState().accessToken) return null;
  try {
    const payload = JSON.parse(atob(peerSession.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now() + 30000 ? peerSession : null;
  } catch { return null; }
}
function forget(message: string | null = null, broadcast = false) {
  epoch += 1;
  peerSession = null;
  refreshFailure = undefined;
  useAuth.setState({ retryAt: 0 });
  try { localStorage.removeItem(retryStorageKey); } catch { /* No credentials are stored here. */ }
  clearSession(message);
  void queryClient.cancelQueries();
  queryClient.clear();
  if (broadcast) channel?.postMessage('signed-out');
}
export function sessionReplaced(expectedToken?: string | null) {
  if (expectedToken && useAuth.getState().accessToken !== expectedToken) return;
  forget(replacedMessage);
}
if (channel)
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (event.data === 'signed-out')
      forget('You have signed out in another tab.');
    const data = event.data as { type?: string; session?: unknown; retryAt?: unknown } | null;
    if (data?.type === 'session-request') publishSession();
    if (data?.type === 'session') {
      const result = sessionResultSchema.safeParse(data.session);
      if (result.success) peerSession = result.data;
    }
    if (data?.type === 'signed-in') {
      const result = sessionResultSchema.safeParse(data.session);
      if (result.success) {
        const previous = useAuth.getState().user;
        if (previous?.id === result.data.user.id) {
          forget();
          acceptSession(result.data);
          peerSession = result.data;
        } else if (previous) forget('A different account signed in on another tab.');
      }
    }
    if (data?.type === 'refresh-blocked' && typeof data.retryAt === 'number' && Number.isFinite(data.retryAt))
      useAuth.setState({ retryAt: Math.max(useAuth.getState().retryAt, data.retryAt) });
  };

if (import.meta.hot)
  import.meta.hot.dispose(() => {
    epoch += 1;
    channel?.close();
  });

export function refreshSession(retry = false): Promise<void> {
  if (refreshing) { lifecycle('refresh-shared'); return refreshing; }
  lifecycle('refresh-start', { retry });
  const started = epoch;
  const hadSession = !!useAuth.getState().user;
  refreshing = cookieLock(async () => {
    if (epoch !== started) return;
    checkRefreshAllowed(retry);
    if (channel && !peerSession) {
      channel.postMessage({ type: 'session-request' });
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    // Always bootstrap inside the lock: another tab may have rotated the shared cookie.
    const bootstrap = await authTransport.get('/auth/csrf', { timeout: 10000 });
    if (epoch !== started) return;
    if (bootstrap.status === 204) throw new MissingSession();
    const csrf = z
      .object({ csrfToken: z.string().min(1) })
      .parse(bootstrap.data.data);
    const result = usablePeerSession(csrf.csrfToken) ?? sessionResultSchema.parse(
      (
        await authTransport.post(
          '/auth/refresh',
          {},
          { headers: { 'X-CSRF-Token': csrf.csrfToken } },
        )
      ).data.data,
    );
    if (epoch === started) {
      const previous = useAuth.getState().user;
      if (previous && previous.id !== result.user.id) forget();
      acceptSession(result);
      refreshFailure = undefined;
      useAuth.setState({ retryAt: 0 });
      try { localStorage.removeItem(retryStorageKey); } catch { /* Optional cooldown persistence. */ }
      publishSession();
      lifecycle('refresh-success');
    }
  })
    .catch((error: unknown) => {
      lifecycle('refresh-failed', { kind: isReplaced(error) ? 'replaced' : isExpired(error) ? 'expired' : axios.isAxiosError(error) && !error.response ? 'network' : 'other' });
      if (epoch === started && isReplaced(error)) sessionReplaced();
      else if (epoch === started && isExpired(error))
        forget(
          hadSession ? 'Your session has expired. Please sign in again.' : null,
        );
      else if (epoch === started) blockRefresh(error);
      throw error;
    })
    .finally(() => {
      refreshing = null;
      useAuth.setState({ reconnecting: false });
    });
  return refreshing;
}
export function initializeSession(retry = false): Promise<void> {
  if (initializing) { lifecycle('initialize-shared'); return initializing; }
  if (useAuth.getState().initialized) { lifecycle('initialize-skipped', { reason: 'already-initialized' }); return Promise.resolve(); }
  if (useAuth.getState().error && !retry) { lifecycle('initialize-skipped', { reason: 'recovery-required' }); return Promise.resolve(); }
  lifecycle('initialize-start', { retry });
  const hadSession = !!useAuth.getState().user;
  useAuth.setState({ loading: true, error: null });
  initializing = refreshSession(retry)
    .catch((error: unknown) => {
      if (isExpired(error)) {
        // A missing/expired refresh cookie is the normal anonymous state. Make
        // public auth pages render instead of leaving session restoration stuck.
        if (!useAuth.getState().initialized)
          forget(hadSession ? 'Your session has expired. Please sign in again.' : null);
        return;
      }
      diagnoseAuthFailure('session initialization failed', error);
      if (!useAuth.getState().initialized)
        useAuth.setState({ error: apiError(error).message });
    })
    .finally(() => {
      useAuth.setState({ loading: false });
      initializing = null;
      lifecycle('initialize-finished', { initialized: useAuth.getState().initialized });
    });
  return initializing;
}
type RetryConfig = NonNullable<AxiosError['config']> & {
  authRetried?: boolean;
  authEpoch?: number;
};
accountClient.interceptors.request.use((config) => {
  (config as RetryConfig).authEpoch = epoch;
  const token = useAuth.getState().accessToken;
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});
accountClient.interceptors.response.use(
  (response) => {
    if ((response.config as RetryConfig).authEpoch !== epoch)
      throw new AxiosError(
        'Account changed while the request was in progress.',
      );
    return response;
  },
  async (error: unknown) => {
    if (
      !axios.isAxiosError(error) ||
      !error.config ||
      error.response?.status !== 401
    )
      throw error;
    const config = error.config as RetryConfig;
    if (config.authEpoch !== epoch) throw error;
    if (isReplaced(error)) {
      const attempted = AxiosHeaders.from(config.headers).get('Authorization');
      if (attempted === `Bearer ${useAuth.getState().accessToken}`) sessionReplaced();
      throw error;
    }
    // A wrong current password is a command failure, not an expired access token.
    if (config.url === '/me/change-password' || config.url?.startsWith('/auth/')) throw error;
    if (config.authRetried) {
      // Another tab can rotate again before this retry arrives. A rejected
      // bearer alone does not prove the shared refresh session has expired.
      const started = epoch;
      const missing = await confirmMissingSession();
      if (epoch === started && missing)
        forget('Your session has expired. Please sign in again.');
      throw error;
    }
    config.authRetried = true;
    const attempted = AxiosHeaders.from(config.headers).get('Authorization');
    const current = useAuth.getState().accessToken;
    // A late 401 from an old session must use the already rotated token, not rotate again.
    if (!current || attempted === `Bearer ${current}`) await refreshSession();
    // Do not replay a previous account's form submission under a replacement identity.
    if (config.authEpoch !== epoch) throw error;
    if (!useAuth.getState().accessToken) throw error;
    // These account endpoints authenticate before invoking the handler; 401 cannot commit a mutation.
    return accountClient.request(config);
  },
);
const googleNext = z.object({
  step: z.enum(['onboard', 'link']),
  email: z.email(),
  displayName: z.string(),
});
export type GoogleNext = z.infer<typeof googleNext>;
const googleResult = z.union([
  sessionResultSchema.extend({ step: z.literal('authenticated') }),
  googleNext,
]);
export const googleDetails = registrationSchema.omit({
  password: true,
  email: true,
});
async function googleCommand(path: string, flowId: string, body: object) {
  return cookieLock(async () => {
    const response = await authTransport.post('/auth/google/' + path, body, {
      headers: { 'X-Google-Flow': flowId },
    });
    const result = googleResult.parse(response.data.data);
    if (result.step === 'authenticated') {
      forget();
      acceptSession({
        accessToken: result.accessToken,
        csrfToken: result.csrfToken,
        user: result.user,
      });
      channel?.postMessage({ type: 'signed-in', session: { accessToken: result.accessToken, csrfToken: result.csrfToken, user: result.user } });
    }
    return result;
  });
}
export const googleApi = {
  start: () =>
    cookieLock(async () =>
      z
        .object({
          flowId: z.uuid(),
          nonce: z.string().min(1),
          clientId: z.string().min(1),
        })
        .parse((await authTransport.post('/auth/google/start', {})).data.data),
    ),
  exchange: (flowId: string, credential: string) =>
    googleCommand('credential', flowId, { credential }),
  context: async (flowId: string) =>
    googleNext.parse(
      (
        await authTransport.get('/auth/google/context', {
          headers: { 'X-Google-Flow': flowId },
        })
      ).data.data,
    ),
  link: (flowId: string, password: string) =>
    googleCommand('link', flowId, { password }),
  register: (flowId: string, details: z.infer<typeof googleDetails>) =>
    googleCommand('register', flowId, googleDetails.parse(details)),
};
export const authApi = {
  sendResetCode: async (email: string) => { await authTransport.post('/auth/password-reset/send', { email }); },
  verifyResetCode: async (code: string) => { await authTransport.post('/auth/password-reset/verify', { code }); },
  completePasswordReset: async (password: string) => { await authTransport.post('/auth/password-reset/complete', { password }); },
  sendAccountCode: async () => { await accountClient.post('/me/email-verification/send', {}, { timeout: 40000 }); },
  verifyAccountCode: async (code: string) => { await accountClient.post('/me/email-verification/verify', { code }); await authApi.currentUser(); },
  acceptPolicy: async () => {
    await accountClient.post('/me/policy-acceptance', { policyAccepted: true });
    const user = useAuth.getState().user;
    if (user) useAuth.setState({ user: { ...user, policyAccepted: true } });
  },
  sendSignupCode: async (email: string) => { await authTransport.post('/auth/signup/send', { email }, { timeout: 40000 }); },
  verifySignupCode: async (code: string) => { await authTransport.post('/auth/signup/verify', { code }); },
  setSignupPassword: async (password: string) => { await authTransport.post('/auth/signup/password', { password }); },
  emailAvailable: async (email: string) => z.object({ available: z.boolean() }).parse((await authTransport.post('/auth/email-availability', { email })).data.data).available,
  register: async (input: RegistrationInput) => cookieLock(async () => {
    const { password: _password, ...details } = registrationSchema.parse(input);
    void _password;
    const response = await authTransport.post('/auth/register', details);
    const result = sessionResultSchema.parse(response.data.data);
    forget();
    acceptSession(result);
    channel?.postMessage({ type: 'signed-in', session: result });
    return result;
  }),
  login: async (input: LoginInput) => {
    useAuth.setState({ loading: true, error: null });
    try {
      await cookieLock(async () => {
        const result = sessionResultSchema.parse(
          (await authTransport.post('/auth/login', loginSchema.parse(input)))
            .data.data,
        );
        forget();
        acceptSession(result);
        channel?.postMessage({ type: 'signed-in', session: result });
      });
    } catch (error) {
      diagnoseAuthFailure('login failed', error);
      useAuth.setState({ error: apiError(error).message });
      throw error;
    } finally {
      useAuth.setState({ loading: false });
    }
  },
  currentUser: async () => {
    const user = userSchema.parse((await accountClient.get('/me')).data.data);
    useAuth.setState({ user });
    return user;
  },
  profile: async () =>
    profileSchema.parse((await accountClient.get('/me/profile')).data.data),
  updateProfile: async (input: ProfileInput) =>
    profileSchema.parse(
      (
        await accountClient.patch(
          '/me/profile',
          profileUpdateSchema.parse(input),
        )
      ).data.data,
    ),
  sessions: async () =>
    sessionsSchema.parse((await accountClient.get('/me/sessions')).data.data),
  revokeOtherSessions: () => accountClient.delete('/me/sessions/others'),
  revokeSession: async (id: string) => {
    await accountClient.delete(`/me/sessions/${z.uuid().parse(id)}`);
    // Recheck in case an explicitly selected session was this browser's session.
    await authApi.currentUser();
  },
  changePassword: async (input: PasswordInput) => {
    // Refresh first, so the command's 401 can unambiguously describe a wrong current password.
    await refreshSession();
    await accountClient.post(
      '/me/change-password',
      passwordChangeSchema.parse(input),
    );
    forget(null, true);
  },
  logout: async () => {
    const requestingToken = useAuth.getState().accessToken;
    useAuth.setState({ loading: true });
    try {
      // Push cleanup must not prevent the session itself from being revoked.
      // The device token is disposable; logout is the security-critical action.
      try {
        await (await import('../pwa/push')).disablePush();
      } catch (error) {
        console.warn('[FoodGuard auth] Push cleanup failed during logout', error);
      }
      await cookieLock(async () => {
        const bootstrap = await authTransport.get('/auth/csrf');
        if (bootstrap.status === 204) throw new MissingSession();
        const csrf = z
          .object({ csrfToken: z.string() })
          .parse(bootstrap.data.data);
        await authTransport.post(
          '/auth/logout',
          {},
          { headers: { 'X-CSRF-Token': csrf.csrfToken, Authorization: `Bearer ${requestingToken ?? ''}` } },
        );
      });
      forget(null, true);
    } catch (error) {
      if (isExpired(error)) forget();
      else throw error; // Keep the account visible so a network failure can be retried honestly.
    } finally {
      useAuth.setState({ loading: false });
    }
  },
};
