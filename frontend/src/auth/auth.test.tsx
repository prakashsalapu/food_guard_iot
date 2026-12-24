import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, AxiosHeaders } from 'axios';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import {
  accountClient,
  authApi,
  authTransport,
  initializeSession,
  refreshSession,
  sessionReplaced,
} from './api';
import { acceptSession, clearSession, useAuth } from './store';
import { homePath, registrationSchema } from './contracts';
import type { Role, SessionResult, User } from './contracts';
import { AccountLayout, AppEntry, RequireAuth, RequireRole, SessionBoundary } from './routes';
import { AccountSelectionPage, LoginPage } from './public-pages';
import { queryClient } from '../lib/query-client';
import { AppErrorBoundary, StartupScreen } from './StartupScreen';
import { apiRoot } from '../lib/api';
import { AuthLayout } from './AuthLayout';

it('places the second community marker on its connecting curve', () => {
  const { container } = render(<MemoryRouter><AuthLayout title="Test" description="Test">Content</AuthLayout></MemoryRouter>);
  const marker = container.querySelector('.auth-community circle[cx="434"]');
  expect(Number(marker?.getAttribute('cy'))).toBeCloseTo(89.56, 1);
});

vi.mock('socket.io-client', () => ({ io: () => ({ on: vi.fn(), off: vi.fn(), onAny: vi.fn(), offAny: vi.fn(), disconnect: vi.fn(), connect: vi.fn(), connected: false }) }));

it.each([
  ['http://localhost:5001', 'http://localhost:5001/api'],
  ['http://localhost:5001/', 'http://localhost:5001/api'],
  ['http://localhost:5001/api/', 'http://localhost:5001/api'],
  ['http://localhost:5001/api/v1', 'http://localhost:5001/api'],
  ['/custom/api', '/custom/api'],
])('normalizes API root %s', (input, expected) => {
  expect(apiRoot(input)).toBe(expected);
});

const user: User = {
  id: 'a0000000-0000-4000-8000-000000000001',
  role: 'DONOR',
  approval: 'APPROVED',
  verified: true,
};
const session: SessionResult = {
  user,
  accessToken: 'unit-access',
  csrfToken: 'unit-csrf',
};
function response(
  config: InternalAxiosRequestConfig,
  data: unknown,
  status = 200,
) {
  return { config, data, status, statusText: '', headers: new AxiosHeaders() };
}
function denied(config: InternalAxiosRequestConfig, status = 401) {
  return new AxiosError(
    'Denied',
    undefined,
    config,
    undefined,
    response(
      config,
      { code: 'UNAUTHENTICATED', message: 'Invalid credentials or session.' },
      status,
    ),
  );
}
function expectNoStoredSessionCredentials() {
  const localKeys = Object.keys(localStorage);
  const sessionKeys = Object.keys(sessionStorage);
  expect(localKeys.filter(key => key !== 'foodguard-dev-lifecycle')).toEqual([]);
  expect(sessionKeys.filter(key => key !== 'foodguard-dev-tab')).toEqual([]);
  const stored = [...localKeys.map(key => localStorage.getItem(key)), ...sessionKeys.map(key => sessionStorage.getItem(key))].join(' ');
  const { accessToken, csrfToken } = useAuth.getState();
  if (accessToken) expect(stored).not.toContain(accessToken);
  if (csrfToken) expect(stored).not.toContain(csrfToken);
}
const originalAuthAdapter = authTransport.defaults.adapter;
const originalAccountAdapter = accountClient.defaults.adapter;
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: vi.fn(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })) });
  // jsdom has no cross-tab Web Locks; real browser tests cover serialization.
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async (_name: string, _options: unknown, action: () => Promise<unknown>) =>
        action(),
    },
  });
  clearSession();
  localStorage.clear();
  useAuth.setState({ initialized: false });
  queryClient.clear();
});
afterEach(() => {
  cleanup();
  authTransport.defaults.adapter = originalAuthAdapter;
  accountClient.defaults.adapter = originalAccountAdapter;
  vi.restoreAllMocks();
});

it.each(['donor', 'orphanage', 'volunteer', 'admin'])('redirects a replaced %s session to its login and clears private cache', async role => {
  acceptSession({ ...session, user: { ...user, role: role.toUpperCase() as Role } });
  queryClient.setQueryData(['private', 'sensitive'], { value: 'private' });
  function Location() { const location = useLocation(); return <output>{location.pathname}</output>; }
  render(<MemoryRouter initialEntries={[`/${role}/dashboard`]}><Location /><SessionBoundary><p>Private dashboard</p></SessionBoundary></MemoryRouter>);
  act(() => sessionReplaced('unit-access'));
  expect(await screen.findByRole('heading', { name: 'Session ended' })).toBeTruthy();
  expect(screen.queryByText('Private dashboard')).toBeNull();
  expect(screen.getByText(role === 'admin' ? '/admin/login' : '/login')).toBeTruthy();
  expect(queryClient.getQueryData(['private', 'sensitive'])).toBeUndefined();
  expect(useAuth.getState().accessToken).toBeNull();
});

it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const)('preserves %s route and cached data on background and focus', role => {
  acceptSession({ ...session, user: { ...user, role } });
  const adapter = vi.fn();
  authTransport.defaults.adapter = adapter;
  queryClient.setQueryData(['private', 'volunteer', 'delivery', 'delivery-id'], { progress: 'PICKED_UP' });
  const route = `/${role.toLowerCase()}/delivery?id=delivery-id`;
  function Location() { const location = useLocation(); return <output>{location.pathname + location.search}</output>; }
  render(<MemoryRouter initialEntries={[route]}><Location /><SessionBoundary><Routes><Route element={<RequireAuth />}><Route path="*" element={<p>Delivery remains mounted</p>} /></Route></Routes></SessionBoundary></MemoryRouter>);
  act(() => {
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('focus'));
  });
  expect(screen.getByText(route)).toBeTruthy();
  expect(screen.getByText('Delivery remains mounted')).toBeTruthy();
  expect(queryClient.getQueryData(['private', 'volunteer', 'delivery', 'delivery-id'])).toEqual({ progress: 'PICKED_UP' });
  expect(useAuth.getState().user?.role).toBe(role);
  expect(adapter).not.toHaveBeenCalled();
});

it('keeps the dashboard available during temporary session recovery failure', async () => {
  acceptSession(session);
  useAuth.setState({ recoveryError: 'Session recovery is unavailable.' });
  const profile = { displayName: 'Test User', adultContact: '123', address: null, servicePoint: { lat: 0, lng: 0 }, available: true };
  vi.spyOn(authApi, 'profile').mockResolvedValue(profile);
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: { items: [], unread: 0, nextCursor: null } } });
  queryClient.setQueryData(['private', 'profile'], profile);
  render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/donor/dashboard']}><Suspense fallback={<p>Loading</p>}><Routes>
    <Route element={<AccountLayout />}><Route path="/donor/dashboard" element={<p>Private dashboard</p>} /></Route>
  </Routes></Suspense></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText('Private dashboard')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('Session recovery is unavailable.');
  expect(screen.getByRole('button', { name: 'Retry session' })).toBeTruthy();
});

it('lets a participant restart email verification after a duplicate registration is rejected', async () => {
  // Registration returns to role selection with the server error after EMAIL_EXISTS.
  sessionStorage.setItem('foodguard-signup-error', 'An account with this email already exists.');
  const send = vi.spyOn(authApi, 'sendSignupCode').mockResolvedValue(undefined);
  render(<MemoryRouter initialEntries={['/register?role=donor']}><AccountSelectionPage /></MemoryRouter>);
  const keyboard = userEvent.setup();
  await keyboard.click(screen.getByRole('button', { name: /^Continue$/ }));
  expect(screen.getByRole('alert').textContent).toBe('An account with this email already exists.');
  await keyboard.type(screen.getByLabelText('Email address'), 'new@example.org');
  await keyboard.click(screen.getByRole('button', { name: 'Send verification code' }));
  expect(send).toHaveBeenCalledWith('new@example.org');
  expect(screen.getByRole('button', { name: 'Verify code' })).toBeTruthy();
});

describe('session transport', () => {
  it('accepts the new-account session from registration without another login', async () => {
    authTransport.defaults.adapter = async (config) => response(config, { data: {
      ...session, user: { ...user, verified: false, operational: true },
    } }, 201);
    const result = await authApi.register({ policyAccepted: true, email: 'adult@example.invalid', password: 'Strong-Password1!', role: 'DONOR',
      displayName: 'Adult', adultContact: '9876543210', servicePoint: { lat: 12, lng: 77 } });
    expect(result?.user.verified).toBe(false);
    expect(useAuth.getState().user?.id).toBe(user.id);
    expect(homePath(result!.user)).toBe('/donor/dashboard');
  });
  it('does not open a session for an unexpected registration receipt', async () => {
    authTransport.defaults.adapter = async (config) => response(config, { data: { message: 'Received.' } }, 202);
    await expect(authApi.register({ policyAccepted: true, email: 'adult@example.invalid', password: 'Strong-Password1!', role: 'DONOR',
      displayName: 'Adult', adultContact: '9876543210', servicePoint: { lat: 12, lng: 77 } })).rejects.toThrow();
    expect(useAuth.getState().user).toBeNull();
  });
  it('fails closed when cross-tab cookie locking is unavailable', async () => {
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: undefined,
    });
    const adapter = vi.fn();
    authTransport.defaults.adapter = adapter;
    await initializeSession();
    expect(adapter).not.toHaveBeenCalled();
    expect(useAuth.getState().initialized).toBe(false);
    expect(useAuth.getState().error).toContain('HTTPS or localhost');
  });
  it('clears the previous account cache when a refresh changes identity', async () => {
    acceptSession(session);
    queryClient.setQueryData(['private', 'profile'], 'previous-account-data');
    const next = {
      ...session,
      user: { ...user, id: 'b0000000-0000-4000-8000-000000000002' },
    };
    authTransport.defaults.adapter = async (config) =>
      response(config, {
        data: config.url === '/auth/csrf' ? { csrfToken: 'csrf' } : next,
      });
    await refreshSession();
    expect(useAuth.getState().user?.id).toBe(next.user.id);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
  it('never replays a previous account request under a replacement identity', async () => {
    acceptSession(session);
    let requests = 0;
    const next = {
      ...session,
      user: { ...user, id: 'b0000000-0000-4000-8000-000000000002' },
    };
    authTransport.defaults.adapter = async (config) =>
      response(config, {
        data: config.url === '/auth/csrf' ? { csrfToken: 'csrf' } : next,
      });
    accountClient.defaults.adapter = async (config) => {
      requests += 1;
      throw denied(config);
    };
    await expect(
      accountClient.patch('/me/profile', {
        displayName: 'Previous account input',
      }),
    ).rejects.toBeInstanceOf(AxiosError);
    expect(requests).toBe(1);
    expect(useAuth.getState().user?.id).toBe(next.user.id);
  });
  it('bootstraps CSRF and restores a session once for concurrent initialization', async () => {
    const calls: string[] = [];
    authTransport.defaults.adapter = async (config) => {
      calls.push(config.url!);
      expect(config.withCredentials).toBe(true);
      if (config.url === '/auth/csrf')
        return response(config, { data: { csrfToken: 'bootstrap' } });
      expect(config.headers.get('X-CSRF-Token')).toBe('bootstrap');
      return response(config, { data: session });
    };
    await Promise.all([initializeSession(), initializeSession()]);
    expect(calls).toEqual(['/auth/csrf', '/auth/refresh']);
    expect(useAuth.getState()).toMatchObject({
      initialized: true,
      user,
      accessToken: 'unit-access',
    });
    expectNoStoredSessionCredentials();
  });
  it('treats a 204 CSRF bootstrap as an anonymous browser without a failed request', async () => {
    const calls: string[] = [];
    authTransport.defaults.adapter = async (config) => {
      calls.push(config.url!);
      return response(config, null, 204);
    };
    await initializeSession();
    expect(calls).toEqual(['/auth/csrf']);
    expect(useAuth.getState()).toMatchObject({ initialized: true, user: null, error: null });
  });
  it('shares one refresh across concurrent 401s and retries with the rotated bearer token', async () => {
    acceptSession(session);
    let rotations = 0;
    authTransport.defaults.adapter = async (config) => {
      if (config.url === '/auth/csrf')
        return response(config, { data: { csrfToken: 'fresh-csrf' } });
      rotations += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return response(config, { data: { ...session, accessToken: 'rotated' } });
    };
    const received: unknown[] = [];
    accountClient.defaults.adapter = async (config) => {
      received.push(config.headers.get('Authorization'));
      if (config.headers.get('Authorization') === 'Bearer unit-access')
        throw denied(config);
      return response(config, { data: {} });
    };
    await Promise.all([
      accountClient.get('/me'),
      accountClient.get('/me/profile'),
      accountClient.get('/me/sessions'),
    ]);
    expect(rotations).toBe(1);
    expect(received.filter((value) => value === 'Bearer rotated')).toHaveLength(
      3,
    );
  });
  it.each([
    { name: 'reuses a live peer session', csrf: 'peer-csrf', expired: false, rotations: 0 },
    { name: 'rejects a peer from a different cookie', csrf: 'different-csrf', expired: false, rotations: 1 },
    { name: 'rotates an expired peer session', csrf: 'peer-csrf', expired: true, rotations: 1 },
  ])('$name under the cookie lock', async ({ csrf, expired, rotations }) => {
    const peer = { ...session, csrfToken: 'peer-csrf', accessToken: `header.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + (expired ? -1 : 600) }))}.signature` };
    const localChannels: BroadcastChannel[] = [];
    const post = vi.spyOn(window.BroadcastChannel.prototype, 'postMessage').mockImplementation(function (this: BroadcastChannel, message: { type?: string }) {
      if (message?.type === 'session-request') {
        localChannels.push(this);
        this.onmessage?.(new MessageEvent('message', { data: { type: 'session', session: peer } }));
      }
    });
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => response(config, {
      data: config.url === '/auth/csrf' ? { csrfToken: csrf } : session,
    }));
    authTransport.defaults.adapter = adapter;
    try {
      await Promise.all([initializeSession(), initializeSession()]);
      expect(adapter.mock.calls.filter(([config]) => config.url === '/auth/refresh')).toHaveLength(rotations);
      expect(useAuth.getState().accessToken).toBe(rotations ? session.accessToken : peer.accessToken);
      expectNoStoredSessionCredentials();
    } finally {
      localChannels[0]?.onmessage?.(new MessageEvent('message', { data: 'signed-out' }));
      post.mockRestore();
    }
  });
  it('does not rotate again for a late old-token response', async () => {
    acceptSession(session);
    let rotations = 0;
    authTransport.defaults.adapter = async (config) => {
      if (config.url === '/auth/csrf')
        return response(config, { data: { csrfToken: 'fresh' } });
      rotations += 1;
      return response(config, { data: { ...session, accessToken: 'rotated' } });
    };
    accountClient.defaults.adapter = async (config) => {
      if (config.headers.get('Authorization') === 'Bearer unit-access') {
        if (config.url === '/me/profile')
          await new Promise((resolve) => setTimeout(resolve, 30));
        throw denied(config);
      }
      return response(config, { data: {} });
    };
    await Promise.all([
      accountClient.get('/me'),
      accountClient.get('/me/profile'),
    ]);
    expect(rotations).toBe(1);
  });
  it('does not mistake another tab rotation for expiration or loop on a retried 401', async () => {
    acceptSession(session);
    queryClient.setQueryData(['private', 'profile'], { contact: 'test' });
    let rotations = 0;
    authTransport.defaults.adapter = async (config) => {
      if (config.url === '/auth/csrf')
        return response(config, { data: { csrfToken: 'csrf' } });
      rotations += 1;
      return response(config, { data: { ...session, accessToken: 'rotated' } });
    };
    accountClient.defaults.adapter = async (config) => {
      throw denied(config);
    };
    await expect(accountClient.get('/me')).rejects.toBeInstanceOf(AxiosError);
    expect(rotations).toBe(1);
    expect(useAuth.getState().user).toEqual(user);
    expect(queryClient.getQueryData(['private', 'profile'])).toEqual({ contact: 'test' });
  });
  it('shares one missing-session confirmation after concurrent retried 401s and clears private data', async () => {
    acceptSession(session);
    queryClient.setQueryData(['private', 'profile'], { contact: 'test' });
    let csrfReads = 0, rotations = 0;
    authTransport.defaults.adapter = async config => {
      if (config.url === '/auth/csrf') {
        csrfReads++;
        if (csrfReads === 1) return response(config, { data: { csrfToken: 'csrf' } });
        await new Promise(resolve => setTimeout(resolve, 20));
        return response(config, null, 204);
      }
      rotations++;
      return response(config, { data: { ...session, accessToken: 'rotated' } });
    };
    accountClient.defaults.adapter = async config => { throw denied(config); };
    const results = await Promise.allSettled([accountClient.get('/me'), accountClient.get('/me/profile'), accountClient.get('/me/sessions')]);
    expect(results.every(result => result.status === 'rejected')).toBe(true);
    expect(rotations).toBe(1);
    expect(csrfReads).toBe(2);
    expect(useAuth.getState().user).toBeNull();
    expect(queryClient.getQueryData(['private', 'profile'])).toBeUndefined();
  });
  it('distinguishes an unavailable service from an anonymous session during bootstrap', async () => {
    const offline = vi.fn(async () => { throw new AxiosError('offline'); });
    authTransport.defaults.adapter = offline;
    await initializeSession();
    await initializeSession();
    expect(offline).toHaveBeenCalledOnce();
    expect(useAuth.getState().initialized).toBe(false);
    expect(useAuth.getState().error).toContain('Cannot connect to FoodGuard. Check your connection and try again.');
    authTransport.defaults.adapter = async (config) => {
      throw denied(config);
    };
    await initializeSession(true);
    expect(useAuth.getState().initialized).toBe(true);
    expect(useAuth.getState().user).toBeNull();
  });
  it.each(['60', new Date(Date.now() + 60000).toUTCString(), 'invalid'])(
    'honors Retry-After %s across concurrent calls, manual retries and reload state', async retryAfter => {
      vi.useFakeTimers();
      const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
        if (config.url === '/auth/csrf') return response(config, { data: { csrfToken: 'csrf' } });
        const error = denied(config, 429);
        error.response!.headers['retry-after'] = retryAfter;
        throw error;
      });
      authTransport.defaults.adapter = adapter;
      try {
        const restoring = Promise.all([initializeSession(), initializeSession()]);
        await vi.advanceTimersByTimeAsync(100);
        await restoring;
        expect(adapter).toHaveBeenCalledTimes(2);
        const deadline = useAuth.getState().retryAt;
        expect(deadline).toBeGreaterThan(Date.now());
        await initializeSession(true);
        expect(adapter).toHaveBeenCalledTimes(2);
        clearSession();
        useAuth.setState({ initialized: false });
        await initializeSession();
        expect(adapter).toHaveBeenCalledTimes(2);
        expect(useAuth.getState().retryAt).toBe(deadline);
        await vi.advanceTimersByTimeAsync(61000);
        authTransport.defaults.adapter = async config => response(config, null, 204);
        const restored = initializeSession(true);
        await vi.advanceTimersByTimeAsync(100);
        await restored;
        expect(useAuth.getState()).toMatchObject({ initialized: true, user: null, retryAt: 0 });
      } finally { vi.useRealTimers(); }
    },
  );
  it('does not restart a failed restoration on remount or an online event', async () => {
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => { throw denied(config, 503); });
    authTransport.defaults.adapter = adapter;
    await initializeSession();
    expect(adapter).toHaveBeenCalledOnce();
    render(<MemoryRouter><AppEntry /></MemoryRouter>);
    window.dispatchEvent(new Event('online'));
    await initializeSession();
    expect(adapter).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/login?recovery=1');
  });
  it('pauses authenticated recovery after an ambiguous refresh until explicit retry', async () => {
    acceptSession(session);
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.url === '/auth/csrf') return response(config, { data: { csrfToken: 'csrf' } });
      throw new AxiosError('response lost');
    });
    authTransport.defaults.adapter = adapter;
    await expect(refreshSession()).rejects.toBeInstanceOf(AxiosError);
    await expect(refreshSession()).rejects.toBeInstanceOf(AxiosError);
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(useAuth.getState().user).toEqual(user);
    authTransport.defaults.adapter = async config => response(config, { data: config.url === '/auth/csrf' ? { csrfToken: 'new-csrf' } : session });
    await refreshSession(true);
    expect(useAuth.getState().recoveryError).toBeNull();
  });
  it('shares one cold-start request across initializers during an outage', async () => {
    vi.useFakeTimers();
    const adapter = vi.fn(async () => { throw new AxiosError('offline'); });
    authTransport.defaults.adapter = adapter;
    try {
      const first = initializeSession();
      const second = initializeSession();
      expect(first).toBe(second);
      await vi.runAllTimersAsync();
      await first;
      expect(adapter).toHaveBeenCalledOnce();
      expect(useAuth.getState()).toMatchObject({ loading: false, reconnecting: false, initialized: false });
    } finally { vi.useRealTimers(); }
  });
  it('preserves an authenticated session and never replays an ambiguous refresh POST', async () => {
    acceptSession(session);
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.url === '/auth/csrf') return response(config, { data: { csrfToken: 'csrf' } });
      throw new AxiosError('response lost');
    });
    authTransport.defaults.adapter = adapter;
    await expect(refreshSession()).rejects.toBeInstanceOf(AxiosError);
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(useAuth.getState().user).toEqual(user);
    expect(useAuth.getState().accessToken).toBe(session.accessToken);
  });
  it('bounds the wait for another tab without bypassing cookie serialization', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (_name: string, options: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')));
      }),
    } });
    try {
      const result = initializeSession();
      await vi.advanceTimersByTimeAsync(75000);
      await result;
      expect(useAuth.getState()).toMatchObject({ loading: false, initialized: false });
      expect(useAuth.getState().error).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });
  it('does not install a refresh result that completes after logout', async () => {
    acceptSession(session);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    authTransport.defaults.adapter = async (config) => {
      if (config.url === '/auth/csrf')
        return response(config, { data: { csrfToken: 'csrf' } });
      if (config.url === '/auth/logout') return response(config, null, 204);
      entered();
      await gate;
      return response(config, { data: session });
    };
    const refresh = refreshSession();
    await ready;
    await authApi.logout();
    release();
    await refresh;
    expect(useAuth.getState().accessToken).toBeNull();
  });
  it('uses fresh CSRF for logout and clears the query cache', async () => {
    acceptSession(session);
    queryClient.setQueryData(['private'], 'private');
    authTransport.defaults.adapter = async (config) => {
      if (config.url === '/auth/csrf')
        return response(config, { data: { csrfToken: 'latest' } });
      expect(config.url).toBe('/auth/logout');
      expect(config.headers.get('X-CSRF-Token')).toBe('latest');
      return response(config, null, 204);
    };
    await authApi.logout();
    expect(useAuth.getState().user).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
  it('keeps a failed network logout retryable', async () => {
    acceptSession(session);
    authTransport.defaults.adapter = async () => {
      throw new AxiosError('offline');
    };
    await expect(authApi.logout()).rejects.toBeInstanceOf(AxiosError);
    expect(useAuth.getState().user).toEqual(user);
  });
  it('discards a private response that arrives after sign-out', async () => {
    acceptSession(session);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    accountClient.defaults.adapter = async (config) => {
      entered();
      await gate;
      return response(config, { data: user });
    };
    authTransport.defaults.adapter = async (config) =>
      response(
        config,
        config.url === '/auth/csrf' ? { data: { csrfToken: 'csrf' } } : null,
      );
    const request = authApi.currentUser();
    await ready;
    await authApi.logout();
    release();
    await expect(request).rejects.toBeInstanceOf(AxiosError);
    expect(useAuth.getState().user).toBeNull();
  });
  it('does not auto-repeat an incorrect current-password command', async () => {
    acceptSession(session);
    let commands = 0;
    authTransport.defaults.adapter = (async (config) =>
      response(config, {
        data: config.url === '/auth/csrf' ? { csrfToken: 'csrf' } : session,
      })) as AxiosAdapter;
    accountClient.defaults.adapter = async (config) => {
      commands += 1;
      throw denied(config);
    };
    await expect(
      authApi.changePassword({
        currentPassword: 'wrong',
        newPassword: 'New-Test-Password2!',
      }),
    ).rejects.toBeInstanceOf(AxiosError);
    expect(commands).toBe(1);
    expect(useAuth.getState().user).toEqual(user);
  });
});

describe('routing and validation', () => {
  it('renders a branded recovery action after a render failure', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function BrokenPage(): never { throw new Error('Render failed'); }
    render(<AppErrorBoundary><BrokenPage /></AppErrorBoundary>);
    expect(screen.getByRole('img', { name: 'FoodGuard' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('could not open');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
  it('disables recovery retries until the cooldown ends', async () => {
    vi.useFakeTimers();
    useAuth.setState({ retryAt: Date.now() + 2000 });
    const retry = vi.fn();
    try {
      render(<StartupScreen error="Please wait" retry={retry} />);
      expect(screen.getByRole('button', { name: 'Try again in 2s' }).hasAttribute('disabled')).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(screen.getByRole('button', { name: 'Try again' }).hasAttribute('disabled')).toBe(false);
      expect(retry).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('opens installed-mode sign-in recovery without another restoration request', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
    const adapter = vi.fn();
    authTransport.defaults.adapter = adapter;
    render(<MemoryRouter initialEntries={['/login?recovery=1']}><SessionBoundary><LoginPage /></SessionBoundary></MemoryRouter>);
    expect(screen.getByLabelText('Email address', { exact: true })).toBeTruthy();
    expect(adapter).not.toHaveBeenCalled();
  });
  it.each(['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)('restores an installed %s launch before opening its dashboard', async role => {
    authTransport.defaults.adapter = async config => response(config, { data: config.url === '/auth/csrf' ? { csrfToken: 'csrf' } : { ...session, user: { ...user, role } } });
    render(<MemoryRouter initialEntries={['/app']}><Routes>
      <Route path="/app" element={<AppEntry />} />
      <Route path={`/${role.toLowerCase()}/dashboard`} element={<p>Restored dashboard</p>} />
    </Routes></MemoryRouter>);
    expect(screen.queryByText('Restored dashboard')).toBeNull();
    expect(await screen.findByText('Restored dashboard')).toBeTruthy();
  });
  it.each(['/admin/login', '/register', '/register/donor', '/register/google'])(
    'keeps public auth route %s available during backend failure', async path => {
      authTransport.defaults.adapter = async config => { throw denied(config, 403); };
      render(<MemoryRouter initialEntries={[path]}><SessionBoundary><p>Public form</p></SessionBoundary></MemoryRouter>);
      expect(screen.getByText('Public form')).toBeTruthy();
      await act(async () => { await initializeSession(); });
      expect(screen.getByText('Public form')).toBeTruthy();
    },
  );
  it('keeps the login form available while session bootstrap is pending', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    authTransport.defaults.adapter = async config => {
      await gate;
      return response(config, null, 204);
    };
    render(<MemoryRouter initialEntries={['/login']}>
      <SessionBoundary><LoginPage /></SessionBoundary>
    </MemoryRouter>);
    try {
      expect(screen.getByLabelText('Email address', { exact: true })).toBeTruthy();
      expect(useAuth.getState().initialized).toBe(false);
    } finally {
      await act(async () => { release(); await initializeSession(); });
    }
  });
  it('shows a bootstrap outage on the login form and allows sign-in after recovery', async () => {
    authTransport.defaults.adapter = async () => { throw new AxiosError('offline'); };
    render(<MemoryRouter initialEntries={['/login']}>
      <SessionBoundary><LoginPage /></SessionBoundary>
    </MemoryRouter>);
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveProperty('textContent', 'Cannot connect to FoodGuard. Check your connection and try again.');
    const keyboard = userEvent.setup();
    await keyboard.type(screen.getByLabelText('Email address', { exact: true }), 'adult@example.invalid');
    await keyboard.type(screen.getByLabelText('Password', { exact: true }), 'test-password');
    const login = vi.fn(async (config: InternalAxiosRequestConfig) => response(config, { data: session }));
    authTransport.defaults.adapter = login;
    await keyboard.click(screen.getByRole('button', { name: /^Sign in$/ }));
    expect(login).toHaveBeenCalledOnce();
    expect(login.mock.calls[0]![0].url).toBe('/auth/login');
    expect(useAuth.getState()).toMatchObject({ initialized: true, user, error: null });
  });
  it('keeps protected content blocked on bootstrap failure', async () => {
    authTransport.defaults.adapter = async () => { throw new AxiosError('offline'); };
    render(<MemoryRouter initialEntries={['/donor/dashboard']}>
      <SessionBoundary><Routes><Route element={<RequireAuth />}><Route path="/donor/dashboard" element={<p>Private dashboard</p>} /></Route></Routes></SessionBoundary>
    </MemoryRouter>);
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveProperty('textContent', 'Cannot connect to FoodGuard. Check your connection and try again.');
    expect(screen.queryByText('Private dashboard')).toBeNull();
    expect(useAuth.getState().initialized).toBe(false);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
  it.each(['/', '/privacy', '/terms', '/unknown'])(
    'renders public route %s without initiating backend bootstrap', async path => {
      const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => { throw denied(config, 503); });
      authTransport.defaults.adapter = adapter;
      render(<MemoryRouter initialEntries={[path]}><SessionBoundary><p>Public content</p></SessionBoundary></MemoryRouter>);
      expect(screen.getByText('Public content')).toBeTruthy();
      expect(adapter).not.toHaveBeenCalled();
    },
  );
  it('does not put a policy gate over public content', () => {
    acceptSession({ ...session, user: { ...user, policyAccepted: false } });
    render(<MemoryRouter><SessionBoundary><p>Landing page</p></SessionBoundary></MemoryRouter>);
    expect(screen.getByText('Landing page')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Privacy Policy and Terms of Service' })).toBeNull();
  });
  it('exposes labelled login controls and an accessible password visibility toggle', async () => {
    clearSession();
    const keyboard = userEvent.setup();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    const password = screen.getByLabelText('Password', { exact: true });
    expect(password.getAttribute('type')).toBe('password');
    await keyboard.click(
      screen.getByRole('button', { name: /^Show password$/ }),
    );
    expect(password.getAttribute('type')).toBe('text');
    expect(
      screen
        .getByRole('button', { name: /^Hide password$/ })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      screen
        .getByLabelText('Email address', { exact: true })
        .getAttribute('autocomplete'),
    ).toBe('username');
  });
  function guards(path: string, role: Role = 'DONOR') {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<p>Login page</p>} />
          <Route path="/unauthorized" element={<p>Unauthorized page</p>} />
          <Route path="/account/status" element={<p>Pending account</p>} />
          <Route element={<RequireAuth />}>
            <Route element={<RequireRole role={role} />}>
              <Route path="/protected" element={<p>Protected dashboard</p>} />
            </Route>
            <Route path="/profile" element={<Outlet />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
  }
  it('waits for initialization before redirecting', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    authTransport.defaults.adapter = async config => { await gate; return response(config, null, 204); };
    guards('/protected');
    expect(screen.getByRole('status').textContent).toContain('Restoring');
    await act(async () => { release(); await initializeSession(); });
  });
  it('redirects anonymous users', () => {
    clearSession();
    guards('/protected');
    expect(screen.getByText('Login page')).toBeTruthy();
  });
  it.each(['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)(
    'permits only the %s role dashboard',
    (role) => {
      acceptSession({ ...session, user: { ...user, role } });
      guards('/protected', role);
      expect(screen.getByText('Protected dashboard')).toBeTruthy();
    },
  );
  it('blocks cross-role access', () => {
    acceptSession(session);
    guards('/protected', 'ADMIN');
    expect(screen.getByText('Unauthorized page')).toBeTruthy();
  });
  it.each([
    { approval: 'SUSPENDED' as const },
  ])('blocks an ineligible account: %j', (patch) => {
    acceptSession({ ...session, user: { ...user, ...patch } });
    guards('/protected');
    expect(screen.getByText('Pending account')).toBeTruthy();
  });
  it('allows a verified pending donor without administrator review', () => {
    acceptSession({ ...session, user: { ...user, approval: 'PENDING' } });
    guards('/protected');
    expect(screen.getByText('Protected dashboard')).toBeTruthy();
  });
  it('requires email verification before opening the dashboard', () => {
    acceptSession({ ...session, user: { ...user, verified: false } });
    guards('/protected');
    expect(screen.getByRole('heading', { name: 'Verify your email' })).toBeTruthy();
    expect(screen.queryByText('Protected dashboard')).toBeNull();
  });
  it.each(['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)('allows an unverified %s dashboard under the temporary policy', (role) => {
    acceptSession({ ...session, user: { ...user, role, verified: false, verificationRequired: false, operational: true } });
    guards('/protected', role);
    expect(screen.getByText('Protected dashboard')).toBeTruthy();
  });
  it('blocks a pending administrator', () => {
    acceptSession({ ...session, user: { ...user, role: 'ADMIN', approval: 'PENDING' } });
    guards('/protected', 'ADMIN');
    expect(screen.getByText('Pending account')).toBeTruthy();
  });
  it('still blocks a suspended account when operational access is claimed', () => {
    acceptSession({ ...session, user: { ...user, approval: 'SUSPENDED', operational: true } });
    guards('/protected');
    expect(screen.getByText('Pending account')).toBeTruthy();
  });
  it('maps all roles to their own dashboard and ineligible accounts to status', () => {
    for (const role of ['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)
      expect(homePath({ ...user, role })).toBe(
        `/${role.toLowerCase()}/dashboard`,
      );
    expect(homePath({ ...user, verified: false })).toBe('/donor/dashboard');
    expect(homePath({ ...user, role: 'ADMIN', verified: false })).toBe('/account/status');
  });
  it('rejects admin registration, blank coordinates, missing contact and excessive UTF-8 password bytes', () => {
    const valid = {
      policyAccepted: true,
      email: 'adult@example.invalid',
      password: 'Test-password-long1!',
      role: 'DONOR',
      displayName: 'Test',
      adultContact: '9876543210',
      servicePoint: { lat: 12, lng: 77 },
    };
    expect(registrationSchema.safeParse(valid).success).toBe(true);
    expect(registrationSchema.safeParse({ ...valid, password: '12345678' }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...valid, password: '1234567' }).success).toBe(false);
    expect(
      registrationSchema.safeParse({ ...valid, role: 'ADMIN' }).success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({ ...valid, adultContact: '' }).success,
    ).toBe(false);
    expect(registrationSchema.safeParse({ ...valid, adultContact: 'adult name' }).success).toBe(false);
    expect(
      registrationSchema.safeParse({
        ...valid,
        servicePoint: { lat: NaN, lng: 77 },
      }).success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({ ...valid, password: 'é'.repeat(37) })
        .success,
    ).toBe(false);
  });
});

