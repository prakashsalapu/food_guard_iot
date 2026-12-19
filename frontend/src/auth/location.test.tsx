import { AddressDetails } from './AddressDetails';
import { profileUpdateSchema } from './contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { LocationSelector, type ServiceLocation } from './LocationSelector';
import { authTransport } from './api';

vi.mock('./LocationMap', () => ({ default: ({ onChange }: { onChange: (point: ServiceLocation) => void }) => <button type="button" onClick={() => onChange({ lat: 12, lng: 77 })}>Move pin</button> }));
function Picker({ onConfirm = vi.fn() }: { onConfirm?: (point: ServiceLocation) => void }) {
  const [address, setAddress] = useState('');
  const [point, setPoint] = useState<ServiceLocation>();
  return <LocationSelector address={address} onAddressChange={setAddress} value={point} onInvalidate={() => setPoint(undefined)} onChange={value => { setAddress(value.address); setPoint(value.point); onConfirm(value.point); }} />;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('selects an address and its provider coordinates with one click', async () => {
  vi.spyOn(authTransport, 'post').mockResolvedValue({ data: { data: [{ address: 'Main Road, Hyderabad', point: { lat: 17, lng: 78 }, reliable: true }] } });
  const confirm = vi.fn(); render(<Picker onConfirm={confirm} />);
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Main Road, Hyderabad' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Main Road, Hyderabad' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm location' }));
  expect(confirm).toHaveBeenCalledWith({ lat: 17, lng: 78 });
  expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('Main Road, Hyderabad');
});
it('allows GPS accuracy above five metres and confirms the detected point', async () => {
  vi.stubGlobal('isSecureContext', true);
  const getCurrentPosition = vi.fn((success: PositionCallback) => success({ coords: { latitude: 11, longitude: 76, accuracy: 18 } } as GeolocationPosition));
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
  vi.spyOn(authTransport, 'post').mockResolvedValue({ data: { data: { address: 'Detected address' } } });
  const confirm = vi.fn(); render(<Picker onConfirm={confirm} />);
  fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
  expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: true }));
  expect(screen.getByText(/18 metres/)).toBeTruthy();
  await waitFor(() => expect((screen.getByRole('button', { name: 'Confirm location' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm location' }));
  expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('Detected address');
  expect(confirm).toHaveBeenCalledWith({ lat: 11, lng: 76 });
});
it('reverse geocodes a moved pin and confirms its matching address', async () => {
  const post = vi.spyOn(authTransport, 'post').mockImplementation(async url => url === '/location/reverse' ? { data: { data: { address: 'Main Road, City' } } } : { data: { data: [] } });
  const confirm = vi.fn(); render(<Picker onConfirm={confirm} />);
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'House 5, near school' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Move pin' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/location/reverse', { lat: 12, lng: 77 }));
  await waitFor(() => expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('Main Road, City'));
  await waitFor(() => expect((screen.getByRole('button', { name: 'Confirm location' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm location' }));
  expect(confirm).toHaveBeenCalledWith({ lat: 12, lng: 77 });
});
it('ignores a delayed reverse lookup after the address changes', async () => {
  let resolve!: (value: unknown) => void;
  vi.spyOn(authTransport, 'post').mockImplementation(url => url === '/location/reverse'
    ? new Promise(done => { resolve = done; }) : Promise.resolve({ data: { data: [] } }));
  const confirm = vi.fn(); render(<Picker onConfirm={confirm} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Move pin' }));
  expect((screen.getByRole('button', { name: 'Confirm location' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'New address' } });
  resolve({ data: { data: { address: 'Old address' } } });
  await waitFor(() => expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('New address'));
  expect(screen.queryByText('Location confirmed')).toBeNull();
  expect(confirm).not.toHaveBeenCalled();
});
it('does not confirm a pin when reverse geocoding fails', async () => {
  vi.spyOn(authTransport, 'post').mockRejectedValue(new Error('unavailable'));
  const confirm = vi.fn(); render(<Picker onConfirm={confirm} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Move pin' }));
  await screen.findByText(/Could not resolve an address/);
  expect((screen.getByRole('button', { name: 'Confirm location' }) as HTMLButtonElement).disabled).toBe(true);
  expect(confirm).not.toHaveBeenCalled();
});
it('does not request location until clicked and reports denial', () => {
  vi.stubGlobal('isSecureContext', true);
  const getCurrentPosition = vi.fn((_success: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1 } as GeolocationPositionError));
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
  render(<Picker />); expect(getCurrentPosition).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Use my current location' }));
  expect(screen.getByText(/permission was denied/)).toBeTruthy();
});

it('validates Indian mobile numbers without changing existing coordinates', () => {
  const base = { displayName: 'Test', address: null, servicePoint: { lat: 12, lng: 77 } };
  expect(profileUpdateSchema.safeParse({ ...base, adultContact: '9876543210' }).success).toBe(true);
  expect(profileUpdateSchema.safeParse({ ...base, adultContact: '+919876543210' }).success).toBe(true);
  expect(profileUpdateSchema.safeParse({ ...base, adultContact: '1234567890' }).success).toBe(false);
  expect(profileUpdateSchema.safeParse({ ...base, adultContact: '987654321' }).success).toBe(false);
});

it('adds rural address details and rejects invalid PIN codes', () => {
  const onApply = vi.fn();
  render(<AddressDetails onApply={onApply} />);
  fireEvent.click(screen.getByText('Add village and landmark details'));
  fireEvent.change(screen.getByLabelText('Village / town'), { target: { value: 'Village' } });
  fireEvent.change(screen.getByLabelText('Landmark'), { target: { value: 'School' } });
  fireEvent.change(screen.getByLabelText('PIN code'), { target: { value: '123' } });
  expect((screen.getByRole('button', { name: 'Use address details' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('PIN code'), { target: { value: '500001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Use address details' }));
  expect(onApply).toHaveBeenCalledWith('Village / town: Village, Landmark: School, PIN code: 500001');
});
