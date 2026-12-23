import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AxiosHeaders } from 'axios';
import { Availability } from './Board';
import { deliveryApi } from './api';
import { accountClient, authApi } from '../auth/api';
import { AdminUsers } from '../dashboard/AdminUsers';
import { queryClient } from '../lib/query-client';

vi.mock('./api', async original => {
  const module = await original<typeof import('./api')>();
  return { ...module, deliveryApi: { ...module.deliveryApi, availability: vi.fn() }, refreshDeliveries: vi.fn(async () => {}) };
});
vi.mock('../auth/api', async original => {
  const module = await original<typeof import('../auth/api')>();
  return { ...module, authApi: { ...module.authApi, profile: vi.fn() } };
});

afterEach(() => { cleanup(); queryClient.clear(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it('displays persisted availability and allows the volunteer to switch it in either direction', async () => {
  let available = true;
  vi.mocked(authApi.profile).mockImplementation(async () => ({ displayName: 'Volunteer', adultContact: '', address: null, servicePoint: { lat: 17, lng: 82 }, available }));
  vi.mocked(deliveryApi.availability).mockImplementation(async next => {
    available = next;
    return { data: {}, status: 200, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() } };
  });
  render(<QueryClientProvider client={queryClient}><MemoryRouter><Availability /></MemoryRouter></QueryClientProvider>);
  const toggle = await screen.findByRole('switch', { name: 'Available for deliveries' });
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
  expect(deliveryApi.availability).toHaveBeenNthCalledWith(1, false, expect.anything());
  expect(deliveryApi.availability).toHaveBeenNthCalledWith(2, true, expect.anything());
});

it('shows the persisted availability on the administrator volunteers page', async () => {
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [
    { id: '11111111-1111-4111-8111-111111111111', email: 'new@example.org', role: 'VOLUNTEER', approval: 'APPROVED', verified: true, createdAt: new Date().toISOString(), displayName: 'New Volunteer', available: true },
    { id: '22222222-2222-4222-8222-222222222222', email: 'existing@example.org', role: 'VOLUNTEER', approval: 'APPROVED', verified: true, createdAt: new Date().toISOString(), displayName: 'Existing Volunteer', available: false },
  ], nextCursor: null } });
  render(<QueryClientProvider client={queryClient}><MemoryRouter><AdminUsers volunteers /></MemoryRouter></QueryClientProvider>);
  expect((await screen.findByText('New Volunteer')).closest('tr')?.textContent).toContain('Available');
  expect(screen.getByText('Existing Volunteer').closest('tr')?.textContent).toContain('Unavailable');
});
