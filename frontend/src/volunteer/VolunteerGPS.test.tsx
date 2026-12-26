import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { VolunteerGPSProvider } from './VolunteerGPS';
import { deliveryApi, keys } from './api';
import { useAuth } from '../auth/store';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useAuth.setState({ user: null }); });
it('keeps one watcher across page changes and clears it on reconnect and logout', async () => {
  const watch = vi.fn(() => 12), clear = vi.fn();
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: watch, clearWatch: clear } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (page: string, userId: string | undefined = 'volunteer') => <QueryClientProvider client={client}><VolunteerGPSProvider userId={userId}><div>{page}</div></VolunteerGPSProvider></QueryClientProvider>;
  const rendered = render(view('Home'));
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(1));
  for (const page of ['Tasks', 'Delivery', 'Devices', 'Profile']) rendered.rerender(view(page));
  expect(watch).toHaveBeenCalledTimes(1);
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(2));
  expect(clear).toHaveBeenCalledWith(12);
  rendered.rerender(view('logout', undefined));
  rendered.unmount(); expect(clear).toHaveBeenCalledTimes(2); client.clear();
});

it('retains an active watcher after a transient assignment refresh failure', async () => {
  const watch = vi.fn(() => 19), clear = vi.fn();
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: watch, clearWatch: clear } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  const list = vi.spyOn(deliveryApi, 'list').mockResolvedValueOnce({ data: [{ id: 'delivery' }] as never, nextCursor: null }).mockRejectedValue(new Error('temporary network failure'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><div>Delivery</div></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(1));
  await act(async () => { await client.invalidateQueries(); });
  expect(list).toHaveBeenCalledTimes(2); expect(clear).not.toHaveBeenCalled();
  client.clear();
});

it('retains the last fix as stale after a GPS timeout', async () => {
  let success!: PositionCallback, failure!: PositionErrorCallback;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (ok: PositionCallback, bad: PositionErrorCallback) => { success = ok; failure = bad; return 1; }, clearWatch: vi.fn() } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  vi.spyOn(deliveryApi, 'location').mockImplementation(async (_id, position) => ({ id: 'fix', capturedAt: new Date(position.timestamp).toISOString() }));
  const { useVolunteerGPS } = await import('./VolunteerGPS');
  function Status() { const gps = useVolunteerGPS(); return <div>{gps.point?.lat ?? 'none'}:{gps.sharing ? 'live' : gps.message}</div>; }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><Status /></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => expect(success).toBeDefined());
  const fix = () => ({ timestamp: Date.now(), coords: { latitude: 10, longitude: 20, accuracy: 5, speed: 0, heading: null } }) as GeolocationPosition;
  await act(async () => success(fix()));
  await waitFor(() => expect(document.body.textContent).toContain('10:live'));
  act(() => failure({ code: 3 } as GeolocationPositionError));
  expect(document.body.textContent).toContain('10:GPS unavailable');
  client.clear();
});


it('does not fetch the same location on both upload completion and its socket event', async () => {
  let receive!: PositionCallback;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (ok: PositionCallback) => { receive = ok; return 1; }, clearWatch: vi.fn() } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  vi.spyOn(deliveryApi, 'location').mockImplementation(async (_id, position) => ({ id: 'fix', capturedAt: new Date(position.timestamp).toISOString() }));
  const latest = vi.fn(async () => null);
  function LocationObserver() { useQuery({ queryKey: keys.location('delivery'), queryFn: latest }); return null; }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><LocationObserver /></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => { expect(receive).toBeDefined(); expect(latest).toHaveBeenCalledTimes(1); });
  await act(async () => { receive({ timestamp: Date.now(), coords: { latitude: 10, longitude: 20, accuracy: 5, speed: 0, heading: null } } as GeolocationPosition); });
  await act(async () => { await client.invalidateQueries({ queryKey: keys.location('delivery') }); });
  expect(latest).toHaveBeenCalledTimes(2);
  client.clear();
});

it('keeps a newer cached GPS fix when an older upload completes', async () => {
  let receive!: PositionCallback;
  let resolveUpload!: (value: { id: string; capturedAt: string }) => void;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (ok: PositionCallback) => { receive = ok; return 1; }, clearWatch: vi.fn() } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  vi.spyOn(deliveryApi, 'location').mockImplementation(() => new Promise(resolve => { resolveUpload = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><div>Delivery</div></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => expect(receive).toBeDefined());
  const time = Date.now();
  act(() => receive({ timestamp: time, coords: { latitude: 10, longitude: 20, accuracy: 5, speed: 0, heading: null } } as GeolocationPosition));
  const newer = { id: 'newer', capturedAt: new Date(time + 1000).toISOString(), lat: 11, lng: 20, accuracyM: 5, stale: false };
  act(() => client.setQueryData(keys.location('delivery'), newer));
  await act(async () => resolveUpload({ id: 'older', capturedAt: new Date(time).toISOString() }));
  expect(client.getQueryData(keys.location('delivery'))).toEqual(newer);
  client.clear();
});
it.each([[5, 30], [0, 12]])('bounds 60 seconds of 1 Hz GPS at speed %s to %s uploads', async (speed, expected) => {
  let receive!: PositionCallback;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (ok: PositionCallback) => { receive = ok; return 1; }, clearWatch: vi.fn() } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  const upload = vi.spyOn(deliveryApi, 'location').mockImplementation(async (_id, position) => ({ id: 'fix', capturedAt: new Date(position.timestamp).toISOString() }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><div /></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => expect(receive).toBeDefined());
  const initial = Date.now();
  let clock = initial;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  for (let second = 0; second < 60; second++) {
    clock = initial + second * 1000;
    await act(async () => receive({ timestamp: clock, coords: { latitude: 10 + second * speed / 111320, longitude: 20, accuracy: 5, speed, heading: 0 } } as GeolocationPosition));
  }
  expect(upload).toHaveBeenCalledTimes(expected);
  client.clear();
});
it('derives a movement heading when mobile GPS omits speed and heading', async () => {
  let receive!: PositionCallback;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (ok: PositionCallback) => { receive = ok; return 1; }, clearWatch: vi.fn() } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  vi.spyOn(deliveryApi, 'location').mockImplementation(async (_id, position) => ({ id: 'fix', capturedAt: new Date(position.timestamp).toISOString() }));
  const { useVolunteerGPS } = await import('./VolunteerGPS');
  function Heading() { const gps = useVolunteerGPS(); return <div data-testid="heading">{gps.heading ?? 'none'}</div>; }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><Heading /></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => expect(receive).toBeDefined());
  const initial = Date.now();
  await act(async () => receive({ timestamp: initial, coords: { latitude: 10, longitude: 20, accuracy: 5, speed: null, heading: null } } as GeolocationPosition));
  await act(async () => receive({ timestamp: initial + 3000, coords: { latitude: 10, longitude: 20.0002, accuracy: 5, speed: null, heading: null } } as GeolocationPosition));
  expect(Number(document.querySelector('[data-testid="heading"]')?.textContent)).toBeCloseTo(90, 1);
  client.clear();
});
it('refreshes GPS once when focus and pageshow resume the active delivery', async () => {
  const watch = vi.fn(() => 1), clear = vi.fn();
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: watch, clearWatch: clear } });
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  vi.spyOn(deliveryApi, 'list').mockResolvedValue({ data: [{ id: 'delivery' }] as never, nextCursor: null });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><VolunteerGPSProvider userId="volunteer"><div /></VolunteerGPSProvider></QueryClientProvider>);
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(1));
  act(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('pageshow')); });
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(2));
  expect(clear).toHaveBeenCalledTimes(1);
  client.clear();
});
