import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LotList } from './Lists';
import { DonationEditor } from './DonationForm';
import { foodApi } from './api';
import { accountClient, authApi, authTransport } from '../auth/api';
import { toLocalInput } from './schema';
vi.mock('../auth/LocationMap', () => ({ default: ({ onChange, onLocate }: { onChange: (p: { lat: number; lng: number }) => void; onLocate: () => void }) => <><button type="button" onClick={() => onChange({ lat: 12, lng: 77 })}>Move pin</button><button type="button" onClick={onLocate}>Use my current location</button></> }));
vi.mock('../auth/PlacesSearch', () => ({ PlacesSearch: () => null }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it('accepts JPEG, PNG and WebP donation photos', () => {
  vi.spyOn(authApi, 'profile').mockRejectedValue(new Error('No saved profile'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  const input = screen.getByLabelText('Food photo') as HTMLInputElement;
  expect(input.accept).toBe('image/jpeg,image/png,image/webp');
  for (const [name, type] of [['photo.jpg', 'image/jpeg'], ['photo.png', 'image/png'], ['photo.webp', 'image/webp']]) {
    fireEvent.change(input, { target: { files: [new File(['fixture'], name, { type })] } });
    expect(screen.getByText(name)).toBeTruthy();
  }
});
it('prefills a requirement and retries fulfilment with the same submission key', async () => {
  vi.stubEnv('VITE_FOOD_REQUIREMENTS_ENABLED', 'true');
  const id = '10000000-0000-4000-8000-000000000001';
  vi.spyOn(accountClient, 'get').mockResolvedValue({ data: { data: [{ id, category: 'BAKERY', quantity: '5', unit: 'SERVING', description: 'Bread', status: 'PENDING', requiredBy: '2099-01-01T12:00:00Z', createdAt: '2026-01-01T10:00:00Z', address: null, lat: null, lng: null, reservationId: null }] } });
  vi.spyOn(authApi, 'profile').mockResolvedValue({ displayName: 'Donor', adultContact: '9876543210', address: 'Saved pickup address', servicePoint: { lat: 17, lng: 78 }, available: true });
  const fulfil = vi.spyOn(accountClient, 'post').mockRejectedValue(new Error('Response lost'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[`/donor/create-donation?requirement=${id}`]}><DonationEditor /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect((screen.getByLabelText('Food description') as HTMLInputElement).value).toBe('Bread'));
  expect((screen.getByLabelText('Quantity (servings)') as HTMLInputElement).value).toBe('5');
  await screen.findByText('Location confirmed');
  fireEvent.change(screen.getByLabelText('Preparation time'), { target: { value: toLocalInput(new Date(Date.now() - 3600000).toISOString()) } });
  fireEvent.change(screen.getByLabelText('Declared use-by'), { target: { value: toLocalInput(new Date(Date.now() + 3600000).toISOString()) } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish donation' }));
  await waitFor(() => expect(fulfil).toHaveBeenCalledTimes(1));
  expect(fulfil.mock.calls[0][0]).toBe(`/food-requirements/${id}/fulfil`);
  expect(fulfil.mock.calls[0][1]).toMatchObject({ category: 'BAKERY', quantity: '5', unit: 'SERVING' });
  await waitFor(() => expect((screen.getByRole('button', { name: 'Publish donation' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Publish donation' }));
  await waitFor(() => expect(fulfil).toHaveBeenCalledTimes(2));
  expect(fulfil.mock.calls[1][2]).toEqual(fulfil.mock.calls[0][2]);
});
it('submits the confirmed pin and complete pickup address', async () => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { onLine: true, geolocation: { getCurrentPosition: (success: PositionCallback) => success({ coords: { latitude: 12, longitude: 77, accuracy: 8 } } as GeolocationPosition) } });
  vi.spyOn(authApi, 'profile').mockRejectedValue(new Error('No saved profile'));
  vi.spyOn(authTransport, 'post').mockResolvedValue({ data: { data: { address: 'Main Road, City' } } });
  const save = vi.spyOn(foodApi, 'save').mockRejectedValue(new Error('Response lost'));
  const upload = vi.spyOn(foodApi, 'upload').mockResolvedValue('33333333-3333-4333-8333-333333333333');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Use my current location' }));
  await waitFor(() => expect((screen.getByLabelText('Pickup address') as HTMLInputElement).value).toBe('Main Road, City'));
  await waitFor(() => expect((screen.getByRole('button', { name: 'Confirm location' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm location' }));
  fireEvent.change(screen.getByLabelText('Food description'), { target: { value: 'Food' } });
  fireEvent.change(screen.getByLabelText('Quantity (servings)'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Preparation time'), { target: { value: toLocalInput(new Date(Date.now() - 3600000).toISOString()) } });
  fireEvent.change(screen.getByLabelText('Declared use-by'), { target: { value: toLocalInput(new Date(Date.now() + 3600000).toISOString()) } });
  fireEvent.click(screen.getByRole('button', { name: 'Vegetarian' }));
  fireEvent.click(screen.getByRole('button', { name: 'Homemade' }));
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [new File(['fixture'], 'food.png', { type: 'image/png' })] } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish donation' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ pickupAddress: 'Main Road, City', pickupPoint: { lat: 12, lng: 77 }, category: 'COOKED', foodTags: ['Vegetarian', 'Homemade'] });
  expect(save.mock.calls[0][0]).toMatchObject({ photoId: '33333333-3333-4333-8333-333333333333' });
  expect(save.mock.calls[0][0]).not.toHaveProperty('allergens');
  expect(save.mock.calls[0][0]).not.toHaveProperty('storageHistory');
  expect(screen.queryByLabelText('Allergens', { exact: true })).toBeNull();
  expect(screen.queryByLabelText('Storage history')).toBeNull();
  await waitFor(() => expect((screen.getByRole('button', { name: 'Publish donation' }) as HTMLButtonElement).disabled).toBe(false));
  const retryButton = screen.getByRole('button', { name: 'Publish donation' });
  fireEvent.click(retryButton);
  fireEvent.click(retryButton);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  expect(save.mock.calls[0][2]).toMatch(/^[0-9a-f-]{36}$/);
  expect(upload).toHaveBeenCalledTimes(1);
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
  vi.spyOn(authApi, 'profile').mockResolvedValue({ displayName: 'Donor', adultContact: '9876543210', address: 'Saved pickup address', servicePoint: { lat: 17, lng: 78 }, available: true });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect((screen.getByLabelText('Pickup address') as HTMLInputElement).value).toBe('Saved pickup address'));
  expect(screen.getByText('Location confirmed')).toBeTruthy();
});

it('offers exactly the requested types and prevents conflicting dietary tags', () => {
  vi.spyOn(authApi, 'profile').mockRejectedValue(new Error('No saved profile'));
  Element.prototype.scrollIntoView = vi.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><DonationEditor /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('combobox', { name: 'Food type' }));
  expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Cooked', 'Bakery', 'Produce', 'Vegetables', 'Fruits', 'Grains', 'Dairy', 'Prepared meals', 'Baked goods', 'Canned foods', 'Beverages', 'Snacks', 'Other']);
  const tagNames = ['Vegetarian', 'Non-Vegetarian', 'Eggetarian', 'Vegan', 'Jain Food', 'Homemade', 'Cooked Food', 'Raw Food', 'Packaged Food', 'Frozen Food'];
  expect(Array.from(screen.getByText('Food tags').parentElement!.querySelectorAll('.food-tag-chip')).map(button => button.textContent)).toEqual(tagNames);
  const vegetarian = screen.getByRole('button', { name: 'Vegetarian' });
  const nonVegetarian = screen.getByRole('button', { name: 'Non-Vegetarian' });
  const vegan = screen.getByRole('button', { name: 'Vegan' });
  fireEvent.click(vegetarian); fireEvent.click(vegan); fireEvent.click(nonVegetarian);
  expect(vegetarian.getAttribute('aria-pressed')).toBe('false');
  expect(vegan.getAttribute('aria-pressed')).toBe('false');
  expect(nonVegetarian.getAttribute('aria-pressed')).toBe('true');
});

it('edits a legacy donation without submitting historical declarations', async () => {
  const old = { id: '22222222-2222-4222-8222-222222222222', category: 'COOKED' as const, description: 'Existing food', quantity: '2', unit: 'SERVING' as const, allergens: ['MILK'], foodTags: ['Nut-Free' as const], storageHistory: 'Chilled', preparedAt: new Date(Date.now() - 3600000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(), status: 'AVAILABLE' as const, version: 1, pickupAddress: 'Saved address', pickupPoint: { lat: 12, lng: 77 } };
  vi.spyOn(foodApi, 'detail').mockResolvedValue(old);
  const save = vi.spyOn(foodApi, 'save').mockRejectedValue(new Error('Test stops before publishing'));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/donations/1/edit']}><Routes><Route path="/donations/:id/edit" element={<DonationEditor />} /></Routes></MemoryRouter></QueryClientProvider>);
  await screen.findByDisplayValue('Existing food');
  fireEvent.click(screen.getByRole('button', { name: 'Homemade' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls[0][0]).toMatchObject({ category: 'COOKED', foodTags: ['Nut-Free', 'Homemade'] });
  expect(save.mock.calls[0][0]).not.toHaveProperty('allergens');
  expect(save.mock.calls[0][0]).not.toHaveProperty('storageHistory');
});
it('filters donations by a newly selected food type', async () => {
  const list = vi.spyOn(foodApi, 'list').mockResolvedValue({ data: [], nextCursor: null });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><LotList role="donor" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('combobox', { name: 'Category' }));
  fireEvent.click(screen.getByRole('option', { name: 'Cooked' }));
  await waitFor(() => expect(list).toHaveBeenCalledWith(expect.objectContaining({ category: 'COOKED' }), undefined));
});
