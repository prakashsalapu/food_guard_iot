import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { accountClient } from '../auth/api';
import { AdminRecords } from './AdminRecords';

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
