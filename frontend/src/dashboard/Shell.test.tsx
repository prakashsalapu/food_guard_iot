import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DashboardShell } from './Shell';
import { authApi } from '../auth/api';

vi.mock('./Notifications', () => ({ Notifications: () => null }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('identifies the workspace search field and preserves navigation', async () => {
  vi.spyOn(authApi, 'profile').mockResolvedValue({ displayName: 'Donor', adultContact: '9000000000', address: null, servicePoint: { lat: 0, lng: 0 }, available: true });
  const user = { id: 'a0000000-0000-4000-8000-000000000001', role: 'DONOR' as const, approval: 'APPROVED' as const, verified: true };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/donor/dashboard']}><Routes>
    <Route element={<DashboardShell user={user} />}>
      <Route path="/donor/dashboard" element={<p>Dashboard content</p>} />
      <Route path="/donor/donations" element={<p>Donations content</p>} />
    </Route>
  </Routes></MemoryRouter></QueryClientProvider>);
  const search = screen.getByRole('combobox', { name: 'Find a workspace page' });
  expect(search.getAttribute('id')).toBe('fg-workspace-search');
  expect(search.getAttribute('name')).toBe('workspace-search');
  fireEvent.change(search, { target: { value: 'My donations' } });
  fireEvent.submit(search.closest('form')!);
  expect(await screen.findByText('Donations content')).toBeTruthy();
  client.clear();
});

it('supports keyboard selection and escape in workspace suggestions', async () => {
  vi.spyOn(authApi, 'profile').mockResolvedValue({ displayName: 'Donor', adultContact: '9000000000', address: null, servicePoint: { lat: 0, lng: 0 }, available: true });
  const user = { id: 'a0000000-0000-4000-8000-000000000001', role: 'DONOR' as const, approval: 'APPROVED' as const, verified: true };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/donor/dashboard']}><Routes>
    <Route element={<DashboardShell user={user} />}>
      <Route path="/donor/dashboard" element={<p>Dashboard content</p>} />
      <Route path="/donor/history" element={<p>History content</p>} />
    </Route>
  </Routes></MemoryRouter></QueryClientProvider>);
  const search = screen.getByRole('combobox', { name: 'Find a workspace page' });
  fireEvent.focus(search);
  expect(screen.getByRole('listbox', { name: 'Workspace pages' })).toBeTruthy();
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(search, { target: { value: 'history' } });
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  expect(screen.getByRole('option', { name: 'Donation history' }).getAttribute('aria-selected')).toBe('true');
  fireEvent.submit(search.closest('form')!);
  expect(await screen.findByText('History content')).toBeTruthy();
  client.clear();
});
