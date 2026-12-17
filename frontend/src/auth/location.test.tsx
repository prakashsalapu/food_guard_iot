import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LocationSelector } from './LocationSelector';
import { AddressDetails } from './AddressDetails';
import { profileUpdateSchema } from './contracts';

vi.mock('./LocationMap', () => ({ default: ({ onChange }: { onChange: (point: { lat: number; lng: number }) => void }) =>
  <button onClick={() => onChange({ lat: 12, lng: 77 })}>Choose test point</button> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('requests one position only after consent and confirms its real coordinates', async () => {
  vi.stubGlobal('isSecureContext', true);
  const getCurrentPosition = vi.fn((success: PositionCallback) => success({ coords: { latitude: 11, longitude: 76, accuracy: 4 } } as GeolocationPosition));
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
  const onChange = vi.fn();
  render(<LocationSelector role="DONOR" onChange={onChange} />);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'USE MY CURRENT LOCATION' }));
  expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm Location' }));
  expect(onChange).toHaveBeenCalledWith({ lat: 11, lng: 76 });
});

it('allows retry after denial and permits a manual point', async () => {
  vi.stubGlobal('isSecureContext', true);
  const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
    failure({ code: 1 } as GeolocationPositionError));
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
  const onChange = vi.fn();
  render(<LocationSelector role="ORPHANAGE" onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'USE MY CURRENT LOCATION' }));
  expect(screen.getByText(/Location permission was denied/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'USE MY CURRENT LOCATION' }));
  expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'CHOOSE LOCATION ON MAP' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Choose test point' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Location' }));
  expect(onChange).toHaveBeenCalledWith({ lat: 12, lng: 77 });
});

it('discards device accuracy when switching to manual selection and can reopen the map', async () => {
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { ...navigator, geolocation: {
    getCurrentPosition: (success: PositionCallback) => success({ coords: { latitude: 11, longitude: 76, accuracy: 18 } } as GeolocationPosition),
  } });
  render(<LocationSelector onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'USE MY CURRENT LOCATION' }));
  expect(screen.getByText(/Device accuracy approximately 18 metres/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Confirm Location' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose test point' }));
  expect((screen.getByRole('button', { name: 'Confirm Location' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Close map' }));
  fireEvent.click(screen.getByRole('button', { name: 'CHOOSE LOCATION ON MAP' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Choose test point' }));
  expect(screen.queryByText(/Device accuracy approximately/)).toBeNull();
});

it('explains timeout, unavailable position, unsupported browsers and insecure contexts', () => {
  const cases = [
    { secure: true, geolocation: { getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 3 } as GeolocationPositionError) }, text: 'timed out' },
    { secure: true, geolocation: { getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 2 } as GeolocationPositionError) }, text: 'unavailable' },
    { secure: true, geolocation: undefined, text: 'does not support' },
    { secure: false, geolocation: undefined, text: 'requires HTTPS' },
  ];
  for (const item of cases) {
    vi.stubGlobal('isSecureContext', item.secure);
    vi.stubGlobal('navigator', { ...navigator, geolocation: item.geolocation });
    render(<LocationSelector onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'USE MY CURRENT LOCATION' }));
    expect(screen.getByText(new RegExp(item.text))).toBeTruthy();
    cleanup();
  }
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
