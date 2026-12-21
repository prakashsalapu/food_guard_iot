import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { accountClient } from '../auth/api';
import { AccountActivitySummary } from './AccountActivitySummary';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('loads the summary on demand and explains what session activity means', async () => {
  const get = vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: { activeSessions: 2, lastSeen: '2026-12-21T10:00:00.000Z' } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AccountActivitySummary userId="00000000-0000-4000-8000-000000000000" /></QueryClientProvider>);
  expect(get).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Show session summary' }));
  expect(await screen.findByText(/Includes sign-in, token refresh and authenticated requests/)).toBeTruthy();
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.getByText(/does not indicate that the user is currently active/)).toBeTruthy();
  expect(get).toHaveBeenCalledTimes(1);
});
