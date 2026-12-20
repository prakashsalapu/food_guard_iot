import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Notifications } from './Notifications';
import { SessionMonitor } from '../auth/SessionMonitor';
import { useAuth } from '../auth/store';
import { keys, type Job } from '../volunteer/api';
import { DeliverySummaryList } from '../deliveries/DeliverySummary';
import { io } from 'socket.io-client';
import { refreshSession } from '../auth/api';
vi.mock('../deliveries/roadRoute', async importOriginal => ({ ...await importOriginal<object>(), useRoadRoute: () => ({ data: undefined }) }));

const live = vi.hoisted(() => ({ handlers: new Map<string, (...args: never[]) => void>(), items: [] as Array<{ id: string; kind: string; resourceId: string; createdAt: string; readAt: string | null }> }));
vi.mock('socket.io-client', () => ({ io: vi.fn(() => ({ on: (event: string, fn: (...args: never[]) => void) => { const previous = live.handlers.get(event); live.handlers.set(event, (...args: never[]) => { previous?.(...args); fn(...args); }); }, off: vi.fn(), offAny: vi.fn(), onAny: (fn: (name: string, event: { deliveryId: string }) => void) => { live.handlers.set('delivery-updated', () => fn('delivery-updated', { deliveryId: 'id' })); }, disconnect: () => {}, connect: vi.fn() })) }));
vi.mock('../pwa/push', () => ({ pushConfigured: false, enablePush: vi.fn(), listenPush: vi.fn() }));
vi.mock('../auth/api', () => ({ accountClient: { defaults: { baseURL: 'http://localhost:5001/api/v1' }, get: async () => ({ data: { data: { items: [...live.items], unread: live.items.filter(item => !item.readAt).length } } }) }, apiError: () => ({ message: 'Unavailable' }), refreshSession: vi.fn(async () => {}), sessionReplaced: vi.fn() }));

afterEach(() => { cleanup(); live.handlers.clear(); live.items = []; useAuth.setState({ user: null, accessToken: null }); vi.restoreAllMocks(); vi.clearAllMocks(); vi.useRealTimers(); });

it('avoids short focus refetches and coalesces long background recovery with reconnect', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  useAuth.setState({ user: { id: 'participant', role: 'ADMIN', approval: 'APPROVED', verified: true }, accessToken: 'token' });
  const overview = vi.fn(async () => 'overview'), profile = vi.fn(async () => 'profile'), photo = vi.fn(async () => 'photo');
  function Data() {
    const a = useQuery({ queryKey: ['private', 'admin-overview'], queryFn: overview });
    const b = useQuery({ queryKey: ['private', 'profile'], queryFn: profile });
    const c = useQuery({ queryKey: ['private', 'food', 'photo', 'id'], queryFn: photo });
    return <span>{a.data} {b.data} {c.data}</span>;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Data /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  await screen.findByText('overview profile photo');
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  const clock = vi.spyOn(Date, 'now');
  const now = Date.now();
  act(() => {
    live.handlers.get('connect')?.();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
  });
  await act(async () => { await Promise.resolve(); });
  expect(overview).toHaveBeenCalledTimes(1); expect(profile).toHaveBeenCalledTimes(1); expect(photo).toHaveBeenCalledTimes(1);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    clock.mockReturnValue(now + 60 * 60 * 1000);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
  });
  await waitFor(() => expect(overview).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(profile).toHaveBeenCalledTimes(2));
  expect(photo).toHaveBeenCalledTimes(1);
  act(() => { (live.handlers.get('disconnect') as unknown as (reason: string) => void)('transport close'); live.handlers.get('connect')?.(); });
  await act(async () => { await Promise.resolve(); });
  expect(overview).toHaveBeenCalledTimes(2);
  expect(profile).toHaveBeenCalledTimes(2); expect(photo).toHaveBeenCalledTimes(1);
});

it('keeps the socket during token rotation and authenticates the next connection with the current token', async () => {
  vi.useFakeTimers();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'participant', role: 'DONOR', approval: 'APPROVED', verified: true }, accessToken: 'first-token' });
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  expect(io).toHaveBeenCalledTimes(1);
  act(() => { useAuth.setState({ accessToken: 'rotated-token' }); });
  expect(io).toHaveBeenCalledTimes(1);
  const authenticate = vi.mocked(io).mock.calls[0][1]?.auth as (callback: (data: { accessToken: string }) => void) => void;
  const credentials = vi.fn(); authenticate(credentials);
  expect(credentials).toHaveBeenCalledWith({ accessToken: 'rotated-token', monitor: false });
  act(() => { (live.handlers.get('disconnect') as unknown as (reason: string) => void)('io server disconnect'); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(refreshSession).not.toHaveBeenCalled();
  expect(vi.mocked(io).mock.results[0].value.connect).toHaveBeenCalledTimes(1);
});

it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const)('%s receives synchronized delivery progress without refreshing the page', async role => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'participant', role, approval: 'APPROVED', verified: true }, accessToken: 'token' });
  let status = 'Accepted';
  const load = vi.fn(async () => status);
  function Progress() {
    const q = useQuery({ queryKey: keys.detail('id'), queryFn: load });
    return <span>{q.data}</span>;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Progress /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  await screen.findByText('Accepted');
  for (const next of ['Heading to Pickup', 'Picked Up', 'On Hold', 'Resumed', 'In Transit', 'Delivered']) {
    status = next;
    act(() => { live.handlers.get('delivery-updated')?.(); });
    await screen.findByText(next);
  }
  expect(load).toHaveBeenCalledTimes(7);
});

it('GPS events refresh authorized location and route without reloading every dashboard query', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'participant', role: 'DONOR', approval: 'APPROVED', verified: true }, accessToken: 'token' });
  let point = 'First fix';
  const location = vi.fn(async () => point), route = vi.fn(async () => point), dashboard = vi.fn(async () => 'Dashboard');
  function Tracking() {
    const gps = useQuery({ queryKey: keys.location('delivery'), queryFn: location });
    const road = useQuery({ queryKey: ['private', 'delivery-road-route', 'delivery'], queryFn: route });
    useQuery({ queryKey: ['private', 'donor', 'summary'], queryFn: dashboard });
    return <><span>{gps.data}</span><span>{road.data}</span></>;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Tracking /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  await screen.findAllByText('First fix');
  point = 'Updated GPS';
  act(() => { (live.handlers.get('location-updated') as unknown as (event: object) => void)({ deliveryId: 'delivery' }); });
  await screen.findByText('Updated GPS');
  expect(location).toHaveBeenCalledTimes(2);
  expect(route).toHaveBeenCalledTimes(1);
  expect(dashboard).toHaveBeenCalledTimes(1);
});
it('a cancellation socket event refreshes active delivery and participant detail queries', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'user', role: 'VOLUNTEER', approval: 'APPROVED', verified: true }, accessToken: 'token' });
  let cancelled = false;
  const loadDetail = vi.fn(async () => cancelled ? 'CANCELLED' : 'ASSIGNED');
  const loadActive = vi.fn(async () => cancelled ? 'No active delivery' : 'Active delivery');
  const loadOtherDetail = vi.fn(async () => 'Unrelated delivery');
  function Dashboard() {
    const detail = useQuery({ queryKey: keys.detail('id'), queryFn: loadDetail });
    const active = useQuery({ queryKey: keys.list({ view: 'active' }), queryFn: loadActive });
    useQuery({ queryKey: keys.detail('another-delivery'), queryFn: loadOtherDetail });
    return <><span>{detail.data}</span><span>{active.data}</span></>;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Dashboard /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  await screen.findByText('ASSIGNED'); await screen.findByText('Active delivery');
  await waitFor(() => expect(live.handlers.has('delivery-updated')).toBe(true));
  cancelled = true;
  act(() => { live.handlers.get('delivery-updated')?.(); });
  await screen.findByText('CANCELLED'); await screen.findByText('No active delivery');
  expect(loadDetail).toHaveBeenCalledTimes(2); expect(loadActive).toHaveBeenCalledTimes(2);
  expect(loadOtherDetail).toHaveBeenCalledTimes(1);
});

it('inbox reconciliation refreshes discovery and unread counts without a socket event', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'recipient', role: 'ORPHANAGE', approval: 'APPROVED', verified: false }, accessToken: 'token' });
  let published = false;
  const discover = vi.fn(async () => published ? 'Nearby donation' : 'No donations');
  function Dashboard() {
    const q = useQuery({ queryKey: ['private', 'food', 'orphanage', 'list'], queryFn: discover });
    return <span>{q.data}</span>;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Dashboard /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  await screen.findByText('No donations');
  await screen.findByRole('button', { name: 'Notifications, 0 unread' });
  published = true;
  live.items = [{ id: 'new', kind: 'DONATION_AVAILABLE', resourceId: 'donation', createdAt: new Date().toISOString(), readAt: null }];
  await act(async () => { await client.refetchQueries({ queryKey: ['private', 'notifications'] }); });
  await screen.findByText('Nearby donation');
  await screen.findByRole('button', { name: 'Notifications, 1 unread' });
  expect(discover).toHaveBeenCalledTimes(2);
  await act(async () => { await client.refetchQueries({ queryKey: ['private', 'notifications'] }); });
  expect(discover).toHaveBeenCalledTimes(2);
});

it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)('%s tracking follows socket progress and removes completed or cancelled work', async role => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'participant', role, approval: 'APPROVED', verified: true }, accessToken: 'token' });
  let status: Job['status'] = 'ASSIGNED';
  function Tracking() {
    const query = useQuery({ queryKey: keys.list({ view: 'tracking' }), queryFn: async (): Promise<Job[]> => [{ id: 'delivery-id', status, version: 1, category: 'COOKED', description: 'Tracked food', quantity: '1', unit: 'KG', distanceM: null, createdAt: new Date().toISOString(), useBy: new Date(Date.now() + 3600000).toISOString() }] });
    return query.data ? <DeliverySummaryList deliveries={query.data} role={role.toLowerCase() as 'donor' | 'orphanage' | 'volunteer'} /> : null;
  }
  render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Tracking /></SessionMonitor></MemoryRouter></QueryClientProvider>);
  await screen.findByText('Tracked food');
  status = 'IN_TRANSIT';
  act(() => { live.handlers.get('delivery-updated')?.(); });
  await waitFor(() => expect(within(screen.getByRole('list', { name: 'Delivery progress' })).getByText('In Transit').closest('li')?.dataset.state).toBe('current'));
  status = 'DELIVERED';
  act(() => { live.handlers.get('delivery-updated')?.(); });
  await screen.findByText('No active deliveries');
  status = 'ASSIGNED';
  act(() => { live.handlers.get('delivery-updated')?.(); });
  await screen.findByText('Tracked food');
  status = 'CANCELLED';
  act(() => { live.handlers.get('delivery-updated')?.(); });
  await screen.findByText('No active deliveries');
});
