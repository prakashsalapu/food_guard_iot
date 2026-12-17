import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DonationEditor } from './DonationForm';
import { foodApi } from './api';
import { toLocalInput } from './schema';

function renderEditor() {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { onLine: true, geolocation: { getCurrentPosition: (success: PositionCallback) => success({ coords: { latitude: 12, longitude: 77, accuracy: 8 } } as GeolocationPosition) } });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('donation location lookup', () => {
  it('selects and deselects donor tags accessibly', () => {
    renderEditor();
    const chip = screen.getByRole('button', { name: 'Vegetarian' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('false');
  });
  it('fills a provider address without changing the detected point', async () => {
    const lookup = vi.spyOn(foodApi, 'reverseGeocode').mockResolvedValue('Address returned by provider');
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
    await screen.findByText('Check the suggested address and edit it if needed.');
    const address = screen.getByLabelText('Pickup address') as HTMLInputElement;
    expect(address.value).toBe('Address returned by provider');
    fireEvent.change(address, { target: { value: 'Corrected address' } });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith({ lat: 12, lng: 77 });
  });
  it('submits detected coordinates after the address is edited', async () => {
    vi.spyOn(foodApi, 'reverseGeocode').mockResolvedValue('Address returned by provider');
    const save = vi.spyOn(foodApi, 'save').mockRejectedValue(new Error('Test stops before publishing'));
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
    await screen.findByText('Check the suggested address and edit it if needed.');
    fireEvent.change(screen.getByLabelText('Pickup address'), { target: { value: 'Corrected address' } });
    fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'Food' } });
    fireEvent.change(screen.getByLabelText('Quantity (servings)'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Preparation time'), { target: { value: toLocalInput(new Date(Date.now() - 3600000).toISOString()) } });
    fireEvent.change(screen.getByLabelText('Declared use-by'), { target: { value: toLocalInput(new Date(Date.now() + 3600000).toISOString()) } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish donation' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toMatchObject({ pickupAddress: 'Corrected address', pickupPoint: { lat: 12, lng: 77 } });
  });
  it('retains address corrections made while the lookup is pending', async () => {
    let complete!: (address: string) => void;
    const lookup = vi.spyOn(foodApi, 'reverseGeocode').mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
    await screen.findByText(/Location detected successfully/);
    expect(lookup).toHaveBeenCalledWith({ lat: 12, lng: 77 });
    const address = screen.getByLabelText('Pickup address') as HTMLInputElement;
    fireEvent.change(address, { target: { value: 'Corrected address' } });
    complete('Address returned by provider');
    await screen.findByText('Your existing address and selected pickup point were kept.');
    expect(address.value).toBe('Corrected address');
  });
  it('allows manual address entry when lookup is unavailable', async () => {
    vi.spyOn(foodApi, 'reverseGeocode').mockRejectedValue(new Error('Unavailable'));
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
    await screen.findByText(/Automatic address lookup is unavailable/);
    const address = screen.getByLabelText('Pickup address') as HTMLInputElement;
    fireEvent.change(address, { target: { value: 'Manual address' } });
    await waitFor(() => expect(address.value).toBe('Manual address'));
    expect(screen.getByText(/Location detected successfully/)).toBeTruthy();
  });
});
