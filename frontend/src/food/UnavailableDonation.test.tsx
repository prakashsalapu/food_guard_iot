import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DonationDetails } from './Details';
import { foodApi } from './api';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it('keeps a reserved notification card and offers a route back to discovery', async () => {
  vi.spyOn(foodApi, 'detail').mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111', category: 'COOKED', description: 'Rice', quantity: '2', unit: 'KG', allergens: [], foodTags: [], storageHistory: '', preparedAt: new Date().toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(), status: 'RESERVED', version: 2, availability: 'ALREADY_RESERVED' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/orphanage/donations/11111111-1111-4111-8111-111111111111']}><Routes><Route path="/orphanage/donations/:id" element={<DonationDetails role="orphanage" />} /></Routes></MemoryRouter></QueryClientProvider>);
  await screen.findByText('Donation Already Reserved!');
  expect(screen.getByText('Rice').closest('.food-display')?.classList.contains('food-display--unavailable')).toBe(true);
  expect(screen.getByRole('button', { name: 'Reserved' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('link', { name: 'Find Another Donation' }).getAttribute('href')).toBe('/orphanage/nearby');
  client.clear();
});
