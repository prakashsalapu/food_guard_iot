import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { accountClient } from '../auth/api';
import { AdminRecordDetail, AdminRecords } from './AdminRecords';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it('shows orphanage requirements in the existing request monitor', async () => {
  vi.stubEnv('VITE_FOOD_REQUIREMENTS_ENABLED', 'true');
  const get = vi.spyOn(accountClient, 'get').mockImplementation(async (_url, config) => {
    const requirement = { id: '10000000-0000-4000-8000-000000000001', status: 'ACCEPTED', createdAt: '2026-01-01T10:00:00Z', requiredBy: '2099-01-01T12:00:00Z', category: 'BAKERY', quantity: '5', unit: 'SERVING', urgent: true, description: '', orphanageName: 'Recipient home', donorName: 'Donor', deliveryId: '10000000-0000-4000-8000-000000000002', deliveryStatus: 'ASSIGNED' };
    const isRequirement = (config?.params as { source?: string } | undefined)?.source === 'requirements';
    return { data: { data: isRequirement ? [requirement] : [], total: isRequirement ? 1 : 0, page: 1, pages: 1 } };
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter><AdminRecords kind="requests" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'View orphanage requests' }));
  expect(await screen.findByText('Recipient home')).toBeTruthy();
  expect(screen.getByText('Donor: Donor')).toBeTruthy();
  expect(screen.getByRole('link', { name: /View delivery/ }).getAttribute('href')).toBe('/admin/deliveries/10000000-0000-4000-8000-000000000002');
  expect(get).toHaveBeenCalledWith('/admin/requests', expect.objectContaining({ params: expect.objectContaining({ source: 'requirements' }) }));
});

it('shows recorded account activity in IST and loads additional pages on demand', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const get = vi.spyOn(accountClient, 'get').mockImplementation(async (url, config) => {
    if (url.endsWith('/account-activity')) {
      const page = (config?.params as { page: number }).page;
      return { data: { data: { lastLogin: '2026-12-22T20:00:00Z', lastLogout: null, totalLogins: 1, total: 21, page, limit: 20,
        items: page === 1 ? [{ activity: 'LOGIN', timestamp: '2026-12-22T20:00:00Z', method: 'GOOGLE' }] : [{ activity: 'LOGOUT', timestamp: '2026-12-21T20:00:00Z', method: 'UNKNOWN' }] } } };
    }
    return { data: { data: { id, email: 'person@example.com', role: 'DONOR', approval: 'APPROVED', verified: true, createdAt: '2026-01-01T00:00:00Z', profile: { displayName: 'Example Person', adultContact: '1234567890', address: null, available: false }, activity: [], counts: { donations: 0, requests: 0, received: 0, volunteered: 0 } } } };
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[`/admin/users/${id}`]}><Routes><Route path="/admin/users/:id" element={<AdminRecordDetail kind="users" />} /></Routes></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole('heading', { name: 'Activity history' })).toBeTruthy();
  const profile = within(screen.getByRole('region', { name: 'Account profile' }));
  expect(profile.getByText('Example Person')).toBeTruthy();
  expect(profile.getByText('person@example.com')).toBeTruthy();
  expect(profile.getByText('Donor')).toBeTruthy();
  expect(profile.getByText('Approved')).toBeTruthy();
  expect(['Donations', 'Requests', 'Delivered'].every(text => !!profile.getByText(text))).toBe(true);
  expect(screen.getByText('Google')).toBeTruthy();
  expect(screen.getAllByText(/23 Dec 2026, 01:30 am/i).length).toBeGreaterThan(0);
  expect(get.mock.calls.filter(([url]) => url.endsWith('/account-activity'))).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Manual logout')).toBeTruthy();
  expect(screen.getByText('Method not recorded')).toBeTruthy();
  expect(get.mock.calls.filter(([url]) => url.endsWith('/account-activity'))).toHaveLength(2);
});

it('shows a compact retry state without summary values when activity fails', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  let attempts = 0;
  vi.spyOn(accountClient, 'get').mockImplementation(async url => {
    if (url.endsWith('/account-activity')) {
      attempts++;
      if (attempts === 1) throw new Error('unavailable');
      return { data: { data: { lastLogin: null, lastLogout: null, totalLogins: 0, total: 0, page: 1, limit: 20, items: [] } } };
    }
    return { data: { data: { id, email: 'person@example.com', role: 'DONOR', approval: 'APPROVED', verified: true, createdAt: '2026-01-01T00:00:00Z', profile: null, activity: [], counts: { donations: 0, requests: 0, received: 0, volunteered: 0 } } } };
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><MemoryRouter initialEntries={[`/admin/users/${id}`]}><Routes><Route path="/admin/users/:id" element={<AdminRecordDetail kind="users" />} /></Routes></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('Total successful logins')).toBeNull();
  expect(screen.queryByText('Not recorded')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No recorded account activity.')).toBeTruthy();
});
