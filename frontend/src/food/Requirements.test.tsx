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
  setup(); expect(screen.getByRole('heading', { name: 'Create Food Request' })).toBeTruthy();
  await screen.findByText('Saved address');
  expect(await screen.findByText('No food requests')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Previous' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Required quantity *'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Required by *'), { target: { value: '2099-01-01T12:00' } });
  fireEvent.click(screen.getByRole('button', { name: 'Urgent' }));
  fireEvent.change(screen.getByLabelText('Additional instructions (optional)'), { target: { value: 'Bread for lunch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish Food Request' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/food-requirements', expect.objectContaining({ category: 'COOKED', quantity: '5', urgent: true, address: 'Saved address', location: { lat: 12, lng: 77 } })));
});

it('filters, edits and cancels pending requirements', async () => {
  mockProfile(); vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => {
    const params = config?.params as { search?: string; status?: string } | undefined;
    return { data: { data: params?.search === 'rice' || params?.status === 'CANCELLED' ? [] : [row] } };
  });
  const patch = vi.spyOn(accountClient, 'patch').mockResolvedValue({ data: {} });
  const post = vi.spyOn(accountClient, 'post').mockResolvedValue({ data: {} });
  setup(); await screen.findByText('Bread for lunch');
  fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: 'rice' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('No matching requests')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await screen.findByText('Bread for lunch');
  fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'Cancelled' }));
  expect(await screen.findByText('No matching requests')).toBeTruthy();
  fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
  fireEvent.click(screen.getByRole('option', { name: 'All statuses' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByLabelText('Additional instructions (optional)'), { target: { value: 'Updated bread' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith(`/food-requirements/${id}`, expect.objectContaining({ description: 'Updated bread' })));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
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

it('opens notification details and discovers nearby requests in distance order', async () => {
  const other = { ...row, id: '10000000-0000-4000-8000-000000000003', orphanageName: 'Near home', distanceM: 500, address: null, lat: null, lng: null, description: 'Fresh fruit' };
  const far = { ...row, orphanageName: 'Far home', distanceM: 4000, address: null, lat: null, lng: null };
  vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => {
    const params = config?.params as { id?: string } | undefined;
    return { data: { data: params?.id ? [far] : [far, other] } };
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[`/donor/requests?requirement=${id}`]}><Requirements role="donor" /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole('heading', { name: 'Request details' })).toBeTruthy();
  expect(screen.getByText(/Address shared after fulfilment/)).toBeTruthy();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Discover Nearby Requests' }));
  await waitFor(() => expect(within(document.querySelectorAll('.requirement-card')[0] as HTMLElement).getByText('Near home')).toBeTruthy());
  const cards = document.querySelectorAll('.requirement-card');
  expect(within(cards[0] as HTMLElement).getByText('Near home')).toBeTruthy();
  expect(within(cards[0] as HTMLElement).getByRole('link', { name: 'Fulfil request' }).getAttribute('href')).toContain(other.id);
  expect(cards).toHaveLength(2);
});

it('shows donor links to their fulfilled donation and delivery', async () => {
  vi.spyOn(accountClient, 'get').mockImplementation(async url => url === '/food-requirements' ? { data: { data: [{ ...row, status: 'IN_PROGRESS', isMine: true, orphanageName: 'Recipient', reservationId }] } } : { data: { data: { requestId: reservationId, deliveryId: id, donationId: id, status: 'ACCEPTED', deliveryStatus: 'ASSIGNED', quantity: '5', unit: 'SERVING', createdAt: row.createdAt } } });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[`/donor/requests?requirement=${id}`]}><Requirements role="donor" /></MemoryRouter></QueryClientProvider>);
  expect((await screen.findByRole('link', { name: 'View delivery' })).getAttribute('href')).toBe(`/donor/deliveries/${id}`);
  expect(screen.getByRole('link', { name: 'View donation' }).getAttribute('href')).toBe(`/donor/donations/${id}`);
  expect(screen.queryByRole('link', { name: 'Fulfil request' })).toBeNull();
});

it('discovers every page and prioritizes urgency followed by distance', async () => {
  const urgent = { ...row, id: '10000000-0000-4000-8000-000000000003', urgent: true, orphanageName: 'Urgent home', distanceM: 4000, requiredBy: '2099-01-02T12:00:00Z' };
  const normal = { ...row, orphanageName: 'Normal home', distanceM: 500 };
  const get = vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => (config?.params as { cursor?: string }).cursor ? { data: { data: [urgent], nextCursor: null } } : { data: { data: [normal], nextCursor: 'next-page' } });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter><Requirements role="donor" /></MemoryRouter></QueryClientProvider>);
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discover Nearby Requests' }));
  await screen.findByText('Urgent home');
  expect(get).toHaveBeenCalledWith('/food-requirements', { params: { status: 'PENDING', sort: 'priority', cursor: 'next-page' } });
  expect(within(document.querySelectorAll('.requirement-card')[0] as HTMLElement).getByText('Urgent home')).toBeTruthy();
});

it('animates while discovering and shows an empty state only after the request', async () => {
  let finish!: (value: { data: { data: typeof row[]; nextCursor: null } }) => void;
  vi.spyOn(accountClient, 'get').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter><Requirements role="donor" /></MemoryRouter></QueryClientProvider>);
  expect(screen.queryByText('No food requests nearby')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Discover Nearby Requests' }));
  await screen.findByText('Searching nearby');
  expect(document.querySelector('.nearby-radar.is-searching')).toBeTruthy();
  finish({ data: { data: [], nextCursor: null } });
  expect(await screen.findByText('No food requests nearby')).toBeTruthy();
});

it('requests the next page using the server cursor', async () => {
  mockProfile();
  const second = { ...row, id: '10000000-0000-4000-8000-000000000003', description: 'Second page' };
  const get = vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => {
    const cursor = (config?.params as { cursor?: string } | undefined)?.cursor;
    return { data: { data: cursor ? [second] : [row], nextCursor: cursor ? null : 'next-page' } };
  });
  setup(); await screen.findByText('Bread for lunch');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Second page')).toBeTruthy();
  expect(get).toHaveBeenCalledWith('/food-requirements', { params: { sort: 'latest', cursor: 'next-page' } });
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(await screen.findByText('Bread for lunch')).toBeTruthy();
});

it('does not fetch while typing and sends the search only on submit', async () => {
  mockProfile();
  const get = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [row], nextCursor: null } });
  setup(); await screen.findByText('Bread for lunch');
  expect(get).toHaveBeenCalledTimes(1);
  const before = get.mock.calls.length;
  fireEvent.change(screen.getByLabelText('Search requests'), { target: { value: 'bread' } });
  expect(get).toHaveBeenCalledTimes(before);
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(get).toHaveBeenCalledWith('/food-requirements', { params: { sort: 'latest', search: 'bread' } }));
});

it('opens a notification-selected request outside the current list', async () => {
  mockProfile();
  const get = vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => ({ data: { data: (config?.params as { id?: string } | undefined)?.id === id ? [row] : [] } }));
  setup(`/orphanage/requests?requirement=${id}`);
  expect(await screen.findByRole('heading', { name: 'Request details' })).toBeTruthy();
  expect(get).toHaveBeenCalledWith('/food-requirements', { params: { id } });
});
