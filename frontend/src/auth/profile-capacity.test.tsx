import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { EditProfilePage, ProfilePage } from './account-pages';
import { authApi } from './api';
import { clearSession, useAuth } from './store';

vi.mock('./LocationSelector', () => ({ LocationSelector: () => <div>Location selector</div> }));
const profile = { displayName: 'Test organization', adultContact: '9876543210', address: 'Test address', servicePoint: { lat: 12, lng: 77 }, available: false, capacities: [{ unit: 'KG', maximum: '10', reserved: '3' }] };
function renderPage(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  useAuth.setState({ user: { id: '10000000-0000-4000-8000-000000000001', role: 'ORPHANAGE', approval: 'PENDING', verified: false } });
  vi.spyOn(authApi, 'profile').mockResolvedValue(profile);
  vi.spyOn(authApi, 'currentUser').mockResolvedValue({ id: '10000000-0000-4000-8000-000000000001', role: 'ORPHANAGE', approval: 'PENDING', verified: false, email: 'organization@example.com' });
});
afterEach(() => { cleanup(); clearSession(); vi.restoreAllMocks(); });

it('does not display stale capacity values on an orphanage profile', async () => {
  renderPage(<ProfilePage />);
  await screen.findByRole('heading', { name: 'Test organization' });
  expect(await screen.findAllByText('organization@example.com')).toHaveLength(2);
  expect(screen.queryByText(/receiving capacity/i)).toBeNull();
  expect(screen.queryByText(/reserved/i)).toBeNull();
});

it('does not offer maximum serving or kilogram settings when editing an orphanage profile', async () => {
  renderPage(<EditProfilePage />);
  await screen.findByDisplayValue('Test organization');
  expect(screen.getByLabelText('Mobile Number')).toBeTruthy();
  expect(screen.queryByLabelText(/maximum servings/i)).toBeNull();
  expect(screen.queryByLabelText(/maximum kilograms/i)).toBeNull();
  expect(screen.queryByText(/receiving capacity/i)).toBeNull();
});
