import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Notifications } from './Notifications';
import { SessionMonitor } from '../auth/SessionMonitor';
import { DeliverySummaryList } from '../deliveries/DeliverySummary';
import { useAuth } from '../auth/store';
import { keys, type Job } from '../volunteer/api';
const connection = vi.hoisted(() => ({ defaults: { baseURL: 'http://127.0.0.1' } }));
vi.mock('../auth/api', () => ({ accountClient: { defaults: connection.defaults, get: async () => ({ data: { data: { items: [], unread: 0 } } }) }, apiError: () => ({ message: 'Unavailable' }), refreshSession: vi.fn(), sessionReplaced: vi.fn() }));
vi.mock('../pwa/push', () => ({ pushConfigured: false, enablePush: vi.fn(), listenPush: vi.fn() }));
vi.mock('../deliveries/roadRoute', async importOriginal => ({ ...await importOriginal<object>(), useRoadRoute: () => ({ data: undefined }) }));
const backendRequire = createRequire(resolve('../backend/package.json'));
const { Server } = backendRequire('socket.io') as { Server: new (http: ReturnType<typeof createServer>, options: { path: string; cors: { origin: string } }) => { once: (name: string, fn: () => void) => void; emit: (name: string, event: object) => void; close: (fn: () => void) => void } };
afterEach(() => { cleanup(); useAuth.setState({ user: null, accessToken: null }); vi.unstubAllEnvs(); });
it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)('%s summary updates over a real isolated Socket.IO connection', async role => {
  const http = createServer();
  const socket = new Server(http, { path: '/api/socket.io', cors: { origin: '*' } });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Test server unavailable');
  const origin = `http://127.0.0.1:${address.port}`;
  connection.defaults.baseURL = origin + '/api/v1';
  vi.stubEnv('VITE_SOCKET_URL', origin);
  const connected = new Promise<void>(resolve => socket.once('connection', resolve));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let status: Job['status'] = 'ASSIGNED';
  const read = vi.fn(async (): Promise<Job[]> => [{ id: 'test-delivery', status, version: 1, category: 'COOKED', description: 'Socket delivery', quantity: '1', unit: 'KG', distanceM: null, createdAt: new Date().toISOString(), useBy: new Date(Date.now() + 3600000).toISOString() }]);
  function Tracking() {
    const query = useQuery({ queryKey: keys.list({ view: 'tracking' }), queryFn: read });
    return query.data ? <DeliverySummaryList deliveries={query.data} role={role.toLowerCase() as 'donor' | 'orphanage' | 'volunteer'} /> : null;
  }
  try {
    useAuth.setState({ user: { id: 'test-participant', role, approval: 'APPROVED', verified: true }, accessToken: 'test-token' });
    render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Tracking /></SessionMonitor></MemoryRouter></QueryClientProvider>);
    await connected;
    await screen.findByText('Socket delivery');
    status = 'IN_TRANSIT';
    act(() => { socket.emit('delivery-updated', { deliveryId: 'test-delivery', eventId: 'transit' }); });
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Delivery progress' })).getByText('In Transit').closest('li')?.dataset.state).toBe('current'));
    status = 'DELIVERED';
    act(() => { socket.emit('delivery-updated', { deliveryId: 'test-delivery', eventId: 'complete' }); });
    await screen.findByText('No active deliveries');
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(3);
  } finally {
    cleanup(); client.clear();
    await new Promise<void>(resolve => socket.close(resolve));
  }
}, 10000);

it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const)('%s receives a location refresh over an isolated Socket.IO connection', async role => {
  const http = createServer();
  const socket = new Server(http, { path: '/api/socket.io', cors: { origin: '*' } });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Test server unavailable');
  const origin = `http://127.0.0.1:${address.port}`;
  connection.defaults.baseURL = origin + '/api/v1';
  vi.stubEnv('VITE_SOCKET_URL', origin);
  const connected = new Promise<void>(resolve => socket.once('connection', resolve));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let point = 'Original GPS';
  const readLocation = vi.fn(async () => point);
  function Tracking() {
    const location = useQuery({ queryKey: keys.location('test-delivery'), queryFn: readLocation });
    return <span>{typeof location.data === 'string' ? location.data : JSON.stringify(location.data)}</span>;
  }
  try {
    useAuth.setState({ user: { id: 'test-participant', role, approval: 'APPROVED', verified: true }, accessToken: 'test-token' });
    render(<QueryClientProvider client={client}><MemoryRouter><SessionMonitor><Notifications /><Tracking /></SessionMonitor></MemoryRouter></QueryClientProvider>);
    await connected;
    await screen.findByText('Original GPS');
    point = 'Updated GPS';
    act(() => { socket.emit('location-updated', { deliveryId: 'test-delivery' }); });
    await screen.findByText('Updated GPS');
    const before = readLocation.mock.calls.length;
    const started = performance.now();
    const accepted = { id: '11111111-1111-4111-8111-111111111111', lat: 12, lng: 77, accuracyM: 5, stale: false, capturedAt: new Date().toISOString() };
    act(() => { socket.emit('location-updated', { deliveryId: 'test-delivery', eventId: 'accepted', data: { location: accepted } }); });
    await waitFor(() => expect(client.getQueryData(keys.location('test-delivery'))).toEqual(accepted));
    const latency = performance.now() - started;
    act(() => {
      socket.emit('location-updated', { deliveryId: 'test-delivery', eventId: 'accepted', data: { location: accepted } });
      socket.emit('location-updated', { deliveryId: 'test-delivery', eventId: 'older', data: { location: { ...accepted, lat: 0, capturedAt: new Date(Date.now() - 10000).toISOString() } } });
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(client.getQueryData(keys.location('test-delivery'))).toEqual(accepted);
    expect(readLocation).toHaveBeenCalledTimes(before);
    console.log(`[navigation socket] ${role}: 3 payload events, 0 location HTTP refetches, accepted latency ${latency.toFixed(1)} ms`);
  } finally {
    cleanup(); client.clear();
    await new Promise<void>(resolve => socket.close(resolve));
  }
}, 10000);
