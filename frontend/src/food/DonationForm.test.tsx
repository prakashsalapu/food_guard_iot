import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DonationEditor } from './DonationForm';
import { foodApi } from './api';
import { authApi, authTransport } from '../auth/api';
import { toLocalInput } from './schema';
vi.mock('../auth/LocationMap', () => ({ default: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => <button type="button" onClick={() => onChange({ lat: 12, lng: 77 })}>Move pin</button> }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('submits the confirmed pin and complete pickup address', async () => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { onLine: true, geolocation: { getCurrentPosition: (success: PositionCallback) => success({ coords: { latitude: 12, longitude: 77, accuracy: 8 } } as GeolocationPosition) } });
  vi.spyOn(authApi, 'profile').mockRejectedValue(new Error('No saved profile'));
  vi.spyOn(authTransport, 'post').mockResolvedValue({ data: { data: { address: 'Main Road, City' } } });
  const save = vi.spyOn(foodApi, 'save').mockRejectedValue(new Error('Test stops before publishing'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect((screen.getByLabelText('Pickup address') as HTMLInputElement).value).toBe('Main Road, City'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm pickup' }));
  fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'Food' } });
  fireEvent.change(screen.getByLabelText('Quantity (servings)'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Preparation time'), { target: { value: toLocalInput(new Date(Date.now() - 3600000).toISOString()) } });
  fireEvent.change(screen.getByLabelText('Declared use-by'), { target: { value: toLocalInput(new Date(Date.now() + 3600000).toISOString()) } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish donation' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ pickupAddress: 'Main Road, City', pickupPoint: { lat: 12, lng: 77 } });
});

it('keeps donor tag selection accessible', () => {
  vi.spyOn(authApi, 'profile').mockRejectedValue(new Error('No saved profile'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  const chip = screen.getByRole('button', { name: 'Vegetarian' });
  expect(chip.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(chip); expect(chip.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(chip); expect(chip.getAttribute('aria-pressed')).toBe('false');
});

it('reuses a saved profile address and point for a new donation', async () => {
  vi.spyOn(authApi, 'profile').mockResolvedValue({ displayName: 'Donor', adultContact: '9876543210', address: 'Saved pickup address', servicePoint: { lat: 17, lng: 78 }, available: true, capacities: [] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect((screen.getByLabelText('Pickup address') as HTMLInputElement).value).toBe('Saved pickup address'));
  expect(screen.getByText('Location confirmed')).toBeTruthy();
});
