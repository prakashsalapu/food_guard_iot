import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { accountClient } from '../auth/api';
import { useAuth } from '../auth/store';
import { Notifications, notificationPath } from './Notifications';

vi.mock('socket.io-client', () => ({ io: () => ({ on: vi.fn(), onAny: vi.fn(), disconnect: vi.fn() }) }));
vi.mock('../pwa/push', () => ({ pushConfigured: false, enablePush: vi.fn(), listenPush: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); useAuth.setState({ user: null, accessToken: null }); });

it('routes requirement notifications to the matching role request page', () => {
  const item = { id: 'n', kind: 'FOOD_REQUIREMENT_AVAILABLE', resourceId: 'request-id', createdAt: new Date().toISOString(), readAt: null };
  expect(notificationPath(item, 'DONOR')).toBe('/donor/requests?requirement=request-id');
  expect(notificationPath({ ...item, kind: 'FOOD_REQUIREMENT_ACCEPTED' }, 'ORPHANAGE')).toBe('/orphanage/requests?requirement=request-id');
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
