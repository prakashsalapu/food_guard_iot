import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { SessionMonitor } from './SessionMonitor';
import { useAuth } from './store';
import type { Role } from './contracts';

const live = vi.hoisted(() => ({ handlers: new Map<string, (...args: never[]) => void>(), connect: vi.fn(), disconnect: vi.fn(), refresh: vi.fn(), replaced: vi.fn(), auth: undefined as undefined | ((callback: (data: { accessToken: string | null }) => void) => void) }));
vi.mock('socket.io-client', () => ({ io: (_origin: string, options: { auth: typeof live.auth }) => { live.auth = options.auth; return { on: (name: string, handler: (...args: never[]) => void) => live.handlers.set(name, handler), connect: live.connect, disconnect: live.disconnect, connected: false }; } }));
vi.mock('./api', () => ({ accountClient: { defaults: { baseURL: 'http://localhost:5001/api/v1' } }, refreshSession: live.refresh, sessionReplaced: live.replaced }));

beforeEach(() => { vi.useFakeTimers(); live.refresh.mockResolvedValue(undefined); });
afterEach(() => { cleanup(); live.handlers.clear(); live.auth = undefined; vi.clearAllMocks(); vi.useRealTimers(); useAuth.setState({ user: null, accessToken: null }); });

it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const)('uses the connected %s token for replacement and reconnects with rotated credentials', async (role: Role) => {
  useAuth.setState({ user: { id: 'participant', role, approval: 'APPROVED', verified: true }, accessToken: 'old-token' });
  render(<SessionMonitor />);
  act(() => { live.auth?.(() => {}); live.handlers.get('connect')?.(); });
  useAuth.setState({ accessToken: 'new-token' });
  act(() => live.auth?.(() => {}));
  act(() => live.handlers.get('session-replaced')?.());
  expect(live.replaced).toHaveBeenCalledWith('old-token');
  act(() => { (live.handlers.get('disconnect') as unknown as (reason: string) => void)('io server disconnect'); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(live.connect).toHaveBeenCalledOnce();
  expect(live.refresh).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new Event('online')));
  await act(async () => { await Promise.resolve(); });
  expect(live.connect).toHaveBeenCalledTimes(2);
  expect(live.refresh).not.toHaveBeenCalled();
});

it('retries a temporary socket dependency failure without rotating credentials', async () => {
  useAuth.setState({ user: { id: 'participant', role: 'DONOR', approval: 'APPROVED', verified: true }, accessToken: 'token' });
  render(<SessionMonitor />);
  act(() => { (live.handlers.get('connect_error') as unknown as (error: Error) => void)(new Error('TEMPORARILY_UNAVAILABLE')); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(live.connect).toHaveBeenCalledOnce();
  expect(live.refresh).not.toHaveBeenCalled();
});
