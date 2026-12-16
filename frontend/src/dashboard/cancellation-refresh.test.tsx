import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Notifications } from './Notifications';
import { useAuth } from '../auth/store';
import { keys } from '../volunteer/api';

const live = vi.hoisted(() => ({ handlers: new Map<string, (...args: never[]) => void>() }));
vi.mock('socket.io-client', () => ({ io: () => ({ on: (event: string, fn: (...args: never[]) => void) => { live.handlers.set(event, fn); }, disconnect: () => {}, connect: () => {} }) }));
vi.mock('../pwa/push', () => ({ pushConfigured: false, enablePush: vi.fn(), listenPush: vi.fn() }));
vi.mock('../auth/api', () => ({ accountClient: { defaults: { baseURL: 'http://localhost:5000/api/v1' }, get: async () => ({ data: { data: { items: [], unread: 0 } } }) }, apiError: () => ({ message: 'Unavailable' }), refreshSession: vi.fn() }));

afterEach(() => { cleanup(); live.handlers.clear(); useAuth.setState({ user: null, accessToken: null }); });
it('a cancellation socket event refreshes active delivery and participant detail queries', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'user', role: 'VOLUNTEER', approval: 'APPROVED', verified: true }, accessToken: 'token' });
  let cancelled = false;
  const loadDetail = vi.fn(async () => cancelled ? 'CANCELLED' : 'ASSIGNED');
  const loadActive = vi.fn(async () => cancelled ? 'No active delivery' : 'Active delivery');
  function Dashboard() {
    const detail = useQuery({ queryKey: keys.detail('delivery'), queryFn: loadDetail });
    const active = useQuery({ queryKey: keys.list({ view: 'active' }), queryFn: loadActive });
    return <><span>{detail.data}</span><span>{active.data}</span></>;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><Notifications /><Dashboard /></MemoryRouter></QueryClientProvider>);
  await screen.findByText('ASSIGNED'); await screen.findByText('Active delivery');
  await waitFor(() => expect(live.handlers.has('delivery-updated')).toBe(true));
  cancelled = true;
  act(() => { live.handlers.get('delivery-updated')?.(); });
  await screen.findByText('CANCELLED'); await screen.findByText('No active delivery');
  expect(loadDetail).toHaveBeenCalledTimes(2); expect(loadActive).toHaveBeenCalledTimes(2);
});
