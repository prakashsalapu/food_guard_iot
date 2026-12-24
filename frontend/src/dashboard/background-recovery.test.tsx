import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { AdminDashboard } from './AdminDashboard';
import { FoodDashboard } from '../food/Dashboard';
import { VolunteerDashboard } from '../volunteer/Board';
import { adminApi } from './adminApi';
import { foodApi, foodKeys } from '../food/api';
import { deliveryApi } from '../volunteer/api';
import { accountClient, authApi } from '../auth/api';
import { requirementKey } from '../food/Requirements';
import { useAuth } from '../auth/store';
import { ProfilePage } from '../auth/account-pages';

vi.mock('./Charts', () => ({ CountBarChart: () => null, CategoryDonutChart: () => null, DeliveryActivityChart: () => null }));
vi.mock('./data', () => ({ dashboardSummaryKey: ['private', 'volunteer', 'summary'], allDonations: async () => [], allDeliveries: async () => [] }));

const page = { data: [], nextCursor: null };
const summary = { active: 0, activeRequests: 37, completed: 37, categories: [], activity: [] };
const profile = { displayName: 'Test User', adultContact: '123', address: null, servicePoint: { lat: 0, lng: 0 }, available: true };
const totals = { users: 37, donors: 0, volunteers: 0, orphanages: 0, donations: 0, availableDonations: 0, reservedDonations: 0, activeDeliveries: 0, completedDeliveries: 0, cancelledOrRejectedDeliveries: 0, openAlerts: 0, enabledDevices: 0 };
const failure = (status: number) => Object.assign(new AxiosError('Request failed'), { response: { status } });

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllEnvs(); useAuth.setState({ user: null, accessToken: null }); });

it.each(['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const)('%s keeps prior dashboard data for a temporary failure but hides it after access is denied', async role => {
  vi.stubEnv('VITE_FOOD_REQUIREMENTS_ENABLED', 'false');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'test-user', role, approval: 'APPROVED', verified: true }, accessToken: 'test-token' });
  vi.spyOn(authApi, 'profile').mockResolvedValue(profile);
  vi.spyOn(foodApi, 'list').mockResolvedValue(page);
  vi.spyOn(foodApi, 'requests').mockResolvedValue(page);
  vi.spyOn(deliveryApi, 'list').mockResolvedValue(page);
  const donor = vi.spyOn(foodApi, 'summary').mockResolvedValue([{ status: 'AVAILABLE', unit: 'KG', lots: 37, quantity: '37' }]);
  const delivery = vi.spyOn(deliveryApi, 'summary').mockResolvedValue(summary);
  const admin = vi.spyOn(adminApi, 'overview').mockResolvedValue({ totals, distribution: [], months: [], recentDonations: [], recentDeliveries: [], recentUsers: [] });
  const key = role === 'ADMIN' ? ['private', 'admin-overview'] : role === 'DONOR' ? foodKeys.summary : ['private', 'volunteer', 'summary'];
  const source = role === 'ADMIN' ? admin : role === 'DONOR' ? donor : delivery;
  const label = role === 'ADMIN' ? 'Registered users' : role === 'DONOR' ? 'Donations posted' : role === 'ORPHANAGE' ? 'Active requests' : 'Completed deliveries';
  render(<QueryClientProvider client={client}><MemoryRouter>{role === 'ADMIN' ? <AdminDashboard /> : role === 'VOLUNTEER' ? <VolunteerDashboard /> : <FoodDashboard role={role.toLowerCase() as 'donor' | 'orphanage'} />}</MemoryRouter></QueryClientProvider>);
  const card = () => screen.getByText(label).closest('.fg-stat') as HTMLElement;
  await waitFor(() => expect(within(card()).getByText('37')).toBeTruthy());
  source.mockRejectedValue(failure(503));
  await act(async () => { await client.refetchQueries({ queryKey: key }); });
  expect(within(card()).getByText('37')).toBeTruthy();
  expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
  source.mockRejectedValue(new AxiosError('Offline', 'ERR_NETWORK'));
  await act(async () => { await client.refetchQueries({ queryKey: key }); });
  expect(within(card()).getByText('37')).toBeTruthy();
  source.mockRejectedValue(failure(403));
  await act(async () => { await client.refetchQueries({ queryKey: key }); });
  await waitFor(() => expect(within(card()).getByText('Unavailable')).toBeTruthy());
  expect(within(card()).queryByText('37')).toBeNull();
  client.clear();
});

it('keeps requirement counts after temporary failures and hides them after access is denied', async () => {
  vi.stubEnv('VITE_FOOD_REQUIREMENTS_ENABLED', 'true');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'test-user', role: 'ORPHANAGE', approval: 'APPROVED', verified: true }, accessToken: 'test-token' });
  vi.spyOn(authApi, 'profile').mockResolvedValue(profile);
  vi.spyOn(foodApi, 'list').mockResolvedValue(page);
  vi.spyOn(deliveryApi, 'list').mockResolvedValue(page);
  vi.spyOn(deliveryApi, 'summary').mockResolvedValue(summary);
  const source = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [], nextCursor: null, activeCount: 37 } });
  render(<QueryClientProvider client={client}><MemoryRouter><FoodDashboard role="orphanage" /></MemoryRouter></QueryClientProvider>);
  const card = () => screen.getByText('Active requests').closest('.fg-stat') as HTMLElement;
  await waitFor(() => expect(within(card()).getByText('37')).toBeTruthy());
  for (const error of [failure(503), new AxiosError('Offline', 'ERR_NETWORK')]) {
    source.mockRejectedValue(error);
    await act(async () => { await client.refetchQueries({ queryKey: requirementKey }); });
    expect(within(card()).getByText('37')).toBeTruthy();
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
  }
  source.mockRejectedValue(failure(403));
  await act(async () => { await client.refetchQueries({ queryKey: requirementKey }); });
  await waitFor(() => expect(within(card()).getByText('Unavailable')).toBeTruthy());
  expect(within(card()).queryByText('37')).toBeNull();
  client.clear();
});

it('retains the profile after a temporary refresh failure and hides it after access is denied', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useAuth.setState({ user: { id: 'test-user', email: 'test@example.com', role: 'ADMIN', approval: 'APPROVED', verified: true }, accessToken: 'test-token' });
  const source = vi.spyOn(authApi, 'profile').mockResolvedValue(profile);
  render(<QueryClientProvider client={client}><MemoryRouter><ProfilePage /></MemoryRouter></QueryClientProvider>);
  await screen.findByRole('heading', { name: 'Test User' });
  source.mockRejectedValue(failure(503));
  await act(async () => { await client.refetchQueries({ queryKey: ['private', 'profile'] }); });
  await screen.findByRole('alert');
  expect(screen.getByRole('heading', { name: 'Test User' })).toBeTruthy();
  source.mockRejectedValue(failure(403));
  await act(async () => { await client.refetchQueries({ queryKey: ['private', 'profile'] }); });
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Test User' })).toBeNull());
  client.clear();
});
