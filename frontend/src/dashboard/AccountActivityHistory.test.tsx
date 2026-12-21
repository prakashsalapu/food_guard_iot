import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { accountClient } from '../auth/api';
import { AccountActivityHistory } from './AccountActivityHistory';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('loads recorded operations on demand and requests the next cursor', async () => {
  const get = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: { data: [{ id: '00000000-0000-4000-8000-000000000001', entity_type: 'DONATION', reason: 'Food published', timestamp: '2026-12-21T10:00:00.000Z' }], nextCursor: 'next' } }).mockResolvedValueOnce({ data: { data: [], nextCursor: null } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AccountActivityHistory userId="00000000-0000-4000-8000-000000000000" /></QueryClientProvider>);
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Show operation history' }));
  expect(await screen.findByText('Food published')).toBeTruthy();
  expect(document.querySelector('time')?.textContent).toContain('IST');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(get.mock.calls[1]?.[1]).toMatchObject({ params: { cursor: 'next' } });
});
