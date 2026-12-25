import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VolunteerGPSProvider } from './VolunteerGPS';
import { deliveryApi } from './api';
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

