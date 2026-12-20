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
  fireEvent.click(screen.getByRole('button', { name: 'Search again' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(screen.getByText('Rice')).toBeTruthy();
  expect(screen.queryByText('Searching nearby')).toBeNull();
  finish({ data: [lot], nextCursor: null });
  await waitFor(() => expect(screen.getByText('Rice')).toBeTruthy());
});
