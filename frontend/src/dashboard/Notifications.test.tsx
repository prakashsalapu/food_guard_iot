import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { accountClient } from '../auth/api';
import { useAuth } from '../auth/store';
import { NotificationGroups, Notifications, notificationPath } from './Notifications';

vi.mock('socket.io-client', () => ({ io: () => ({ on: vi.fn(), onAny: vi.fn(), disconnect: vi.fn() }) }));
vi.mock('../pwa/push', () => ({ pushConfigured: false, enablePush: vi.fn(), listenPush: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); useAuth.setState({ user: null, accessToken: null }); });

it('routes requirement notifications to the matching role request page', () => {
  const item = { id: 'n', kind: 'FOOD_REQUIREMENT_AVAILABLE', resourceId: 'request-id', createdAt: new Date().toISOString(), readAt: null };
  expect(notificationPath(item, 'DONOR')).toBe('/donor/requests?requirement=request-id');
  expect(notificationPath({ ...item, kind: 'FOOD_REQUIREMENT_ACCEPTED' }, 'ORPHANAGE')).toBe('/orphanage/requests?requirement=request-id');
});

it('shows distinct messages for the orphanage, winning donor, and competing donors', () => {
  const base = { resourceId: 'request-id', createdAt: new Date().toISOString(), readAt: null };
  render(<NotificationGroups items={[
    { ...base, id: 'orphanage', kind: 'FOOD_REQUIREMENT_ACCEPTED' },
    { ...base, id: 'winner', kind: 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU' },
    { ...base, id: 'other', kind: 'FOOD_REQUIREMENT_UNAVAILABLE' },
  ]} onOpen={() => {}} />);
  expect(screen.getByText('Your food request has been accepted.')).toBeTruthy();
  expect(screen.getByText('You have successfully accepted the food request.')).toBeTruthy();
  expect(screen.getByText('This food request is no longer available.')).toBeTruthy();
});

it('uses only supplied event details and verified delivery states', () => {
  const base = { resourceId: 'request-id', createdAt: new Date().toISOString(), readAt: null };
  render(<NotificationGroups items={[
    { ...base, id: 'request', kind: 'FOOD_REQUIREMENT_URGENT', context: { quantity: '50', unit: 'SERVING', category: 'COOKED', organizationName: 'Community Home', distanceM: 2400, deadline: '2099-01-01T12:00:00Z' } },
    { ...base, id: 'accepted', kind: 'FOOD_REQUIREMENT_ACCEPTED', context: { actorName: 'Bhanu', quantity: '50', unit: 'SERVING', category: 'COOKED' } },
    { ...base, id: 'heading', kind: 'delivery-updated', context: { actorName: 'Ravi', state: 'HEADING_TO_PICKUP' } },
    { ...base, id: 'transit', kind: 'delivery-updated', context: { organizationName: 'Community Home', state: 'IN_TRANSIT' } },
    { ...base, id: 'unknown', kind: 'delivery-updated', context: { actorName: 'Ravi', state: 'ASSIGNED' } },
  ]} onOpen={() => {}} />);
  expect(screen.getByText('50 servings of cooked requested urgently')).toBeTruthy();
  expect(screen.getByText(/Orphanage Community Home needs food.*2.4 km away/)).toBeTruthy();
  expect(screen.getByText('Donor Bhanu has accepted your food request')).toBeTruthy();
  expect(screen.getByText('Volunteer Ravi is heading to your pickup location')).toBeTruthy();
  expect(screen.getByText('Your food is on its way!')).toBeTruthy();
  expect(screen.getByText('Volunteer Ravi is handling your delivery')).toBeTruthy();
});

it('filters the loaded inbox with All and Unread tabs', async () => {
  const base = { resourceId: 'food', createdAt: new Date().toISOString() };
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: { items: [{ ...base, id: 'unread', kind: 'FOOD_REQUIREMENT_URGENT', readAt: null }, { ...base, id: 'read', kind: 'DELIVERY_AVAILABLE', readAt: new Date().toISOString() }], unread: 1, nextCursor: null } } });
  useAuth.setState({ user: { id: 'owner', role: 'DONOR', approval: 'APPROVED', verified: true }, accessToken: 'synthetic-token' });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter><Notifications /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
  expect(await screen.findByText('Delivery task available')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Unread (1)' }));
  expect(screen.queryByText('Delivery task available')).toBeNull();
  expect(screen.getByText('Urgent food request nearby')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'All' }));
  expect(screen.getByText('Delivery task available')).toBeTruthy();
  cache.clear();
});

it('loads 125 notifications without duplicate rows and reconciles individual and all reads', async () => {
  const rows = Array.from({ length: 125 }, (_, i) => ({ id: `notification-${i}`, kind: 'DONATION_AVAILABLE', resourceId: `food-${i}`, createdAt: new Date(2026, 0, 1, 0, i).toISOString(), readAt: null as string | null }));
  vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => {
    const start = Number((config?.params as { cursor?: string } | undefined)?.cursor ?? 0);
    // A reconnect can overlap pages; the UI must render each ID once.
    return { data: { data: { items: rows.slice(start ? start - 1 : 0, start + 50), unread: rows.filter(row => !row.readAt).length, nextCursor: start + 50 < rows.length ? String(start + 50) : null } } };
  });
  vi.spyOn(accountClient, 'patch').mockImplementation(async url => {
    rows.find(row => url.endsWith('/' + row.id))!.readAt = new Date().toISOString();
    return { data: {} };
  });
  vi.spyOn(accountClient, 'post').mockImplementation(async () => {
    rows.forEach(row => { row.readAt = new Date().toISOString(); });
    return { data: {} };
  });
  useAuth.setState({ user: { id: 'owner', role: 'ORPHANAGE', approval: 'APPROVED', verified: true }, accessToken: 'synthetic-token' });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter><Notifications /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 125 unread' }));
  fireEvent.click(screen.getByRole('button', { name: 'Load older notifications' }));
  await waitFor(() => expect(document.querySelectorAll('.fg-notification-row')).toHaveLength(100));
  fireEvent.click(screen.getByRole('button', { name: 'Load older notifications' }));
  await waitFor(() => expect(document.querySelectorAll('.fg-notification-row')).toHaveLength(125));
  fireEvent.click(document.querySelectorAll<HTMLButtonElement>('.fg-notification-row')[124]);
  await screen.findByRole('button', { name: 'Notifications, 124 unread' });
  fireEvent.click(screen.getByRole('button', { name: 'Notifications, 124 unread' }));
  fireEvent.click(screen.getByRole('button', { name: /Mark all read/ }));
  await screen.findByRole('button', { name: 'Notifications, 0 unread' });
  cache.clear();
}, 15000);

it('uses completion copy for every role without changing the delivery link', () => {
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
    const item = { id: 'done', kind: 'DELIVERY_RECEIPT_CONFIRMED', resourceId: 'delivery', createdAt: new Date().toISOString(), readAt: null };
    const view = render(<MemoryRouter><NotificationGroups items={[item]} role={role} onOpen={() => {}} /></MemoryRouter>);
    expect(screen.getByText('Delivery Completed')).toBeTruthy();
    expect(notificationPath(item, role)).toContain('delivery');
    view.unmount();
  }
});
