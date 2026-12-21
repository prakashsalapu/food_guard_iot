import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { NearbyDiscovery } from './NearbyDiscovery';
import { foodApi, type Food } from './api';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('keeps existing donation cards mounted while nearby results refresh', async () => {
  const lot: Food = { id: '11111111-1111-4111-8111-111111111111', category: 'COOKED', description: 'Rice', quantity: '2', unit: 'KG', foodTags: [], preparedAt: '2026-01-01T10:00:00Z', useBy: '2099-01-01T12:00:00Z', status: 'AVAILABLE', version: 1 };
  let finish!: (value: { data: Food[]; nextCursor: null }) => void;
  const list = vi.spyOn(foodApi, 'list').mockResolvedValueOnce({ data: [lot], nextCursor: null })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[{ pathname: '/orphanage/nearby', state: { discover: true } }]}><NearbyDiscovery LotCard={({ lot: item }) => <div>{item.description}</div>} /></MemoryRouter></QueryClientProvider>);
  await screen.findByText('Rice');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Results' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(screen.getByText('Rice')).toBeTruthy();
  expect(screen.queryByText('Searching nearby')).toBeNull();
  expect(screen.getByRole('status').textContent).toBe('Refreshing results');
  finish({ data: [lot], nextCursor: null });
  await waitFor(() => expect(screen.getByText('Rice')).toBeTruthy());
});

it('discovers all pages within 5 km, ignores old filters, and orders nearest first', async () => {
  const base: Food = { id: '11111111-1111-4111-8111-111111111111', category: 'COOKED', description: 'Far food', quantity: '2', unit: 'KG', foodTags: [], preparedAt: '2026-01-01T10:00:00Z', useBy: '2099-01-01T12:00:00Z', status: 'AVAILABLE', version: 1, distanceM: 3000 };
  const list = vi.spyOn(foodApi, 'list').mockResolvedValueOnce({ data: [base], nextCursor: 'next-page' })
    .mockResolvedValueOnce({ data: [{ ...base, id: '22222222-2222-4222-8222-222222222222', description: 'Near food', distanceM: 500 }], nextCursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/orphanage/nearby?category=BAKERY&minQuantity=50&sort=latest']}><NearbyDiscovery LotCard={({ lot: item }) => <div data-testid="donation">{item.description}</div>} /></MemoryRouter></QueryClientProvider>);
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sort & Filter' })).toBeNull();
  expect(list).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discover Nearby Food' }));
  await screen.findByText('Near food');
  expect(list).toHaveBeenNthCalledWith(1, { radiusM: '5000' }, undefined);
  expect(list).toHaveBeenNthCalledWith(2, { radiusM: '5000' }, 'next-page');
  expect(screen.getAllByTestId('donation').map(card => card.textContent)).toEqual(['Near food', 'Far food']);
});

it('explains when no eligible donations are nearby', async () => {
  vi.spyOn(foodApi, 'list').mockResolvedValue({ data: [], nextCursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><NearbyDiscovery LotCard={() => null} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Discover Nearby Food' }));
  expect(await screen.findByText('No donations nearby')).toBeTruthy();
  expect(screen.getByText(/no eligible food donations within 5 km/i)).toBeTruthy();
});
