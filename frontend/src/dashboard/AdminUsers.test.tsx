import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { accountClient } from '../auth/api';
import { AdminUsers } from './AdminUsers';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('shows the directory while statistics are delayed or fail, and does not refetch counts on role changes', async () => {
  let rejectSummary!: (reason: Error) => void;
  const delayed = new Promise<never>((_resolve, reject) => { rejectSummary = reject; });
  const get = vi.spyOn(accountClient, 'get').mockImplementation(async url => {
    if (url === '/admin/users/summary') return delayed;
    if (url === '/admin/users/last-logins') throw new Error('audit unavailable');
    return { data: { data: [{ id: '11111111-1111-4111-8111-111111111111', email: 'person@example.org', role: 'DONOR', approval: 'APPROVED', verified: true, createdAt: '2026-12-20T00:00:00Z', displayName: 'Example Person', available: false }], nextCursor: null } };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><AdminUsers /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText('Example Person')).toBeTruthy();
  await waitFor(() => expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole('button', { name: 'Donors' }));
  await waitFor(() => expect(get.mock.calls.filter(([url]) => url === '/admin/users').length).toBe(2));
  expect(get.mock.calls.filter(([url]) => url === '/admin/users/summary')).toHaveLength(1);
  rejectSummary(new Error('summary unavailable'));
  await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
  expect(screen.getByText('Example Person')).toBeTruthy();
});
