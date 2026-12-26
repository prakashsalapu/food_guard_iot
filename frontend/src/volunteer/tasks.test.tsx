import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { Tasks } from './Board';
import { deliveryApi, keys, refreshDeliveries, type Job, type Delivery } from './api';
import { accountClient, authApi } from '../auth/api';
import { useAuth } from '../auth/store';
vi.mock('./api', async original => { const module = await original<typeof import('./api')>(); return { ...module, deliveryApi: { ...module.deliveryApi, list: vi.fn(), detail: vi.fn(), command: vi.fn(), availability: vi.fn() }, refreshDeliveries: vi.fn(async () => {}) }; });
vi.mock('../auth/api', async original => { const module = await original<typeof import('../auth/api')>(); return { ...module, authApi: { ...module.authApi, profile: vi.fn() } }; });
const id = '6e2c9e8c-5c7b-4cb4-9299-1dc513aa4cf9';
const target: Job = { id, category: 'COOKED', description: 'Selected food', quantity: '2', unit: 'KG', status: 'AWAITING_CLAIM', version: 1, distanceM: 800, createdAt: new Date().toISOString(), useBy: new Date(Date.now() + 3600000).toISOString() };
const selected: Delivery = { ...target, iotRequired: false, permittedActions: ['claim'] };
let busy: Job[] = [], client: QueryClient;
function Location() { const location = useLocation(); return <output data-testid="location">{location.pathname + location.search}</output>; }
function setup() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/volunteer/tasks?taskId=' + id]}><Routes><Route path="/volunteer/tasks" element={<Tasks />} /><Route path="/volunteer/delivery" element={<p>Delivery route reached</p>} /></Routes><Location /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  busy = [];
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (success: PositionCallback) => success({} as GeolocationPosition) } });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.removeAttribute('open'); } });
  vi.mocked(authApi.profile).mockResolvedValue({ displayName: 'Volunteer', adultContact: '', address: null, servicePoint: { lat: 17, lng: 82 }, available: true });
  vi.mocked(deliveryApi.list).mockImplementation(async filters => ({ data: filters.view === 'active' ? busy : [target], nextCursor: null }));
  vi.mocked(deliveryApi.detail).mockResolvedValue(selected);
  vi.mocked(deliveryApi.command).mockResolvedValue({ data: {}, status: 200, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() } });
});
afterEach(() => { cleanup(); client?.clear(); useAuth.setState({ user: null, accessToken: null }); vi.restoreAllMocks(); vi.clearAllMocks(); });
it('provides a visible selected-task action without a false existing-assignment warning or duplicate task', async () => {
  setup(); const review = await screen.findByRole('button', { name: 'Review and claim' });
  expect(review.hasAttribute('disabled')).toBe(false);
  expect(screen.getAllByRole('heading', { name: 'Selected food' })).toHaveLength(1);
  expect(screen.queryByText(/An existing assignment must be safely closed/)).toBeNull();
  expect(screen.queryByText(/You have a current delivery/)).toBeNull();
  expect(deliveryApi.command).not.toHaveBeenCalled();
});
it('rechecks eligibility and only claims the selected ID after explicit confirmation', async () => {
  setup(); fireEvent.click(await screen.findByRole('button', { name: 'Review and claim' }));
  const confirm = await screen.findByRole('button', { name: 'Claim delivery' });
  await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
  expect(deliveryApi.command).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await screen.findByText('Delivery route reached');
  expect(deliveryApi.command).toHaveBeenCalledWith(id, 'claim', expect.any(String));
  expect(refreshDeliveries).toHaveBeenCalled();
  expect(screen.getByTestId('location').textContent).toBe('/volunteer/delivery?id=' + id);
});
it('removes the cached claim action when eligibility refresh denies access after another volunteer wins', async () => {
  setup();
  await screen.findByRole('button', { name: 'Review and claim' });
  const response = { data: { code: 'FORBIDDEN', message: 'Access denied.' }, status: 403, statusText: 'Forbidden', headers: {}, config: { headers: new AxiosHeaders() } };
  vi.mocked(deliveryApi.detail).mockRejectedValue(new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, response));
  await act(async () => { await client.invalidateQueries({ queryKey: keys.detail(id) }); });
  await screen.findByText(/Access denied. This record/);
  expect(screen.queryByRole('button', { name: 'Review and claim' })).toBeNull();
  expect(deliveryApi.command).not.toHaveBeenCalled();
});
it('warns and blocks claiming only for a real current assignment, including safety holds', async () => {
  busy = [{ ...target, id: 'held-assignment', status: 'HOLD' }]; setup();
  await screen.findByText('Your current delivery needs safety review');
  expect(screen.queryByRole('button', { name: 'Review and claim' })).toBeNull();
  expect(screen.getByRole('link', { name: 'View current delivery' }).getAttribute('href')).toBe('/volunteer/delivery?id=held-assignment');
  expect(deliveryApi.command).not.toHaveBeenCalled();
});
it('shows an already assigned selected hold as reviewable without a duplicate busy warning', async () => {
  busy = [{ ...target, status: 'HOLD' }];
  vi.mocked(deliveryApi.detail).mockResolvedValue({ ...selected, status: 'HOLD', permittedActions: [] });
  setup();
  await screen.findByText('This delivery is on hold and requires safety review. Open it to see the recorded reason.');
  expect(screen.queryByText('Your current delivery needs safety review')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Review and claim' })).toBeNull();
  expect(screen.getByRole('link', { name: 'View delivery' }).getAttribute('href')).toBe('/volunteer/delivery?id=' + id);
});
it('keeps the real claim conflict explanation instead of replacing it with a generic task message', async () => {
  const response = { data: { code: 'STATE_CONFLICT', message: 'Another volunteer just accepted this delivery.' }, status: 409, statusText: 'Conflict', headers: {}, config: { headers: new AxiosHeaders() } };
  vi.mocked(deliveryApi.command).mockRejectedValue(new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, response));
  setup(); fireEvent.click(await screen.findByRole('button', { name: 'Review and claim' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Claim delivery' }));
  await screen.findByText('Another volunteer just accepted this delivery.');
  expect(screen.queryByText('That task is no longer available to claim. The task list has been refreshed.')).toBeNull();
});
it('renders photo failure as a small non-blocking message and keeps claim available', async () => {
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER', approval: 'APPROVED', verified: true }, accessToken: 'test' });
  vi.mocked(deliveryApi.detail).mockResolvedValue({ ...selected, photoId: '11111111-1111-4111-8111-111111111111' });
  const photo = vi.spyOn(accountClient, 'get').mockRejectedValue(new Error('Photo temporarily unavailable'));
  setup(); await screen.findByText('Food photo unavailable');
  expect(photo).toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Review and claim' }).hasAttribute('disabled')).toBe(false);
  expect(screen.queryByText(/Access denied/)).toBeNull();
});
it('shows a stale notification as an unavailable card and clears the selection', async () => {
  vi.mocked(deliveryApi.detail).mockResolvedValue({ ...selected, status: 'ASSIGNED', availability: 'ALREADY_ASSIGNED', permittedActions: [] });
  setup();
  await screen.findByText('Donation Already Assigned!');
  expect(screen.getByRole('button', { name: 'Assigned' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('Selected food').closest('.food-display')?.classList.contains('food-display--unavailable')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Find Another Task' }));
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/volunteer/tasks'));
  expect(refreshDeliveries).toHaveBeenCalled();
});
it('shows tasks from all nearby pages', async () => {
  const rice = { ...target, id: '11111111-1111-4111-8111-111111111111', description: 'Rice meal', foodTags: ['Vegetarian'] };
  const bread = { ...target, id: '22222222-2222-4222-8222-222222222222', description: 'Fresh bread', category: 'BAKERY' as const, quantity: '5' };
  vi.mocked(deliveryApi.list).mockImplementation(async (filters, cursor) => filters.view === 'active' ? { data: [], nextCursor: null } : cursor ? { data: [bread], nextCursor: null } : { data: [rice], nextCursor: 'next' });
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Discover Nearby Tasks' }));
  await screen.findByText('Fresh bread');
  expect(screen.getByText('Rice meal')).toBeTruthy();
  expect(screen.queryByRole('searchbox', { name: 'Search tasks' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sort & Filter' })).toBeNull();
  expect(deliveryApi.list).toHaveBeenCalledWith({ view: 'nearby' }, 'next');
});

it('refreshes nearby tasks and reports the result', async () => {
  let nearbyCalls = 0;
  vi.mocked(deliveryApi.list).mockImplementation(async filters => {
    if (filters.view === 'active') return { data: [], nextCursor: null };
    nearbyCalls += 1;
    return { data: nearbyCalls === 1 ? [] : [{ ...target, id: '22222222-2222-4222-8222-222222222222', description: 'New delivery' }], nextCursor: null };
  });
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Discover Nearby Tasks' }));
  expect(screen.getByRole('heading', { name: 'Searching nearby' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Search again' }));
  expect(screen.getByRole('heading', { name: 'Searching nearby' })).toBeTruthy();
  expect(await screen.findByText('New delivery')).toBeTruthy();
  expect(await screen.findByText('Search complete. 1 task found.')).toBeTruthy();
  expect(nearbyCalls).toBe(2);
});


it('prompts offline volunteers to go online before discovering tasks', async () => {
  vi.mocked(authApi.profile).mockResolvedValue({ displayName: 'Volunteer', adultContact: '', address: null, servicePoint: { lat: 17, lng: 82 }, available: false });
  setup();
  expect(await screen.findByRole('heading', { name: 'Go online to find nearby tasks' })).toBeTruthy();
  vi.mocked(deliveryApi.availability).mockImplementation(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: 'Go online' }));
  await waitFor(() => expect(deliveryApi.availability).toHaveBeenCalledWith(true, expect.anything()));
  expect(vi.mocked(deliveryApi.list).mock.calls.some(([filters]) => filters.view === 'nearby')).toBe(false);
  act(() => client.setQueryData(['private', 'profile'], { displayName: 'Volunteer', adultContact: '', address: null, servicePoint: { lat: 17, lng: 82 }, available: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Discover Nearby Tasks' }));
  expect(screen.getByRole('heading', { name: 'Searching nearby' })).toBeTruthy();
  await waitFor(() => expect(vi.mocked(deliveryApi.list).mock.calls.some(([filters]) => filters.view === 'nearby')).toBe(true));
});

it('does not claim when location permission is denied', async () => {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (_success: PositionCallback, failure: PositionErrorCallback) => failure({ code: 1 } as GeolocationPositionError) } });
  setup(); fireEvent.click(await screen.findByRole('button', { name: 'Review and claim' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Claim delivery' }));
  await screen.findByText('Allow location access before accepting a delivery.');
  expect(deliveryApi.command).not.toHaveBeenCalled();
});
