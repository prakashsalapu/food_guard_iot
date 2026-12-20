import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { accountClient, authApi } from '../auth/api';
import { Requirements } from './Requirements';

vi.mock('../auth/LocationSelector', () => ({ LocationSelector: ({ address }: { address: string }) => <p>Saved location: {address}</p> }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const id = '10000000-0000-4000-8000-000000000001';
const reservationId = '10000000-0000-4000-8000-000000000002';
const row = { id, category: 'BAKERY', quantity: '5', unit: 'SERVING', description: 'Bread for lunch', status: 'PENDING', requiredBy: '2099-01-01T12:00:00Z', createdAt: '2026-01-01T10:00:00Z', address: 'Saved address', lat: 12, lng: 77, reservationId: null };
function setup(url = '/orphanage/requests') {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[url]}><Requirements role="orphanage" /></MemoryRouter></QueryClientProvider>);
}
function mockProfile() { vi.spyOn(authApi, 'profile').mockResolvedValue({ displayName: 'Recipient', adultContact: '1234567890', address: 'Saved address', servicePoint: { lat: 12, lng: 77 }, available: false }); }

it('creates a requirement using the registered location', async () => {
  mockProfile(); vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [] } });
  const post = vi.spyOn(accountClient, 'post').mockResolvedValue({ data: { data: { id } } });
  setup(); await waitFor(() => expect((screen.getByRole('button', { name: 'Create Food Request' }) as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(screen.getByRole('button', { name: 'Create Food Request' }));
  expect(screen.getByText('Saved location: Saved address')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Food category'), { target: { value: 'BAKERY' } });
  fireEvent.change(screen.getByLabelText('Required quantity'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Needed by'), { target: { value: '2099-01-01T12:00' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Bread for lunch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save request' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/food-requirements', expect.objectContaining({ category: 'BAKERY', quantity: '5', address: 'Saved address', location: { lat: 12, lng: 77 } })));
});

it('filters, edits and cancels pending requirements', async () => {
  mockProfile(); vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [row] } });
  const patch = vi.spyOn(accountClient, 'patch').mockResolvedValue({ data: {} });
  const post = vi.spyOn(accountClient, 'post').mockResolvedValue({ data: {} });
  setup(); await screen.findByText('Bread for lunch');
  fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: 'rice' } });
  expect(screen.getByText('No matching requests')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'CANCELLED' } });
  expect(screen.getByText('No matching requests')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Updated bread' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save request' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith(`/food-requirements/${id}`, expect.objectContaining({ description: 'Updated bread' })));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save request' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith(`/food-requirements/${id}/cancel`, {}));
});

it('opens notification-selected details and links to linked delivery', async () => {
  mockProfile();
  vi.spyOn(accountClient, 'get').mockImplementation(async url => url === '/food-requirements' ? { data: { data: [{ ...row, status: 'IN_PROGRESS', reservationId }] } } : { data: { data: { requestId: reservationId, deliveryId: id, donationId: id, status: 'ACCEPTED', deliveryStatus: 'ASSIGNED', quantity: '5', unit: 'SERVING', createdAt: row.createdAt } } });
  setup(`/orphanage/requests?requirement=${id}`);
  expect(await screen.findByRole('heading', { name: 'Request details' })).toBeTruthy();
  expect((await screen.findByRole('link', { name: 'View delivery' })).getAttribute('href')).toBe(`/orphanage/deliveries/${id}`);
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
});

it('shows donor requirements, sorts by distance and opens notification details', async () => {
  const other = { ...row, id: '10000000-0000-4000-8000-000000000003', orphanageName: 'Near home', distanceM: 500, address: null, lat: null, lng: null, description: 'Fresh fruit' };
  const far = { ...row, orphanageName: 'Far home', distanceM: 4000, address: null, lat: null, lng: null };
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [far, other] } });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[`/donor/requests?requirement=${id}`]}><Requirements role="donor" /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole('heading', { name: 'Request details' })).toBeTruthy();
  expect(screen.getByText(/Address shared after fulfilment/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'distance' } });
  const cards = document.querySelectorAll('.requirement-card');
  expect(within(cards[0] as HTMLElement).getByText('Near home')).toBeTruthy();
  expect(within(cards[0] as HTMLElement).getByRole('link', { name: 'Fulfil request' }).getAttribute('href')).toContain(other.id);
  fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: 'Far home' } });
  expect(document.querySelectorAll('.requirement-card')).toHaveLength(1);
});

it('shows donor links to their fulfilled donation and delivery', async () => {
  vi.spyOn(accountClient, 'get').mockImplementation(async url => url === '/food-requirements' ? { data: { data: [{ ...row, status: 'IN_PROGRESS', isMine: true, orphanageName: 'Recipient', reservationId }] } } : { data: { data: { requestId: reservationId, deliveryId: id, donationId: id, status: 'ACCEPTED', deliveryStatus: 'ASSIGNED', quantity: '5', unit: 'SERVING', createdAt: row.createdAt } } });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[`/donor/requests?requirement=${id}`]}><Requirements role="donor" /></MemoryRouter></QueryClientProvider>);
  expect((await screen.findByRole('link', { name: 'View delivery' })).getAttribute('href')).toBe(`/donor/deliveries/${id}`);
  expect(screen.getByRole('link', { name: 'View donation' }).getAttribute('href')).toBe(`/donor/donations/${id}`);
  expect(screen.queryByRole('link', { name: 'Fulfil request' })).toBeNull();
});
