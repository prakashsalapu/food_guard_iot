import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Tracking } from './Tracking';
import { deliveryApi } from './api';
import { useAuth } from '../auth/store';
import { VolunteerGPSProvider } from './VolunteerGPS';

const mocks = vi.hoisted(() => ({ canvas: vi.fn(), client: { invalidateQueries: vi.fn(), setQueryData: vi.fn() }, latest: { data: undefined as unknown, error: null, isError: false, isFetching: false, refetch: vi.fn() } }));
vi.mock('@tanstack/react-query', async importOriginal => ({ ...await importOriginal<object>(), useQuery: (options: { queryKey: readonly unknown[] }) => options.queryKey[2] === 'list' ? { data: { data: [{ id: 'job' }] }, error: null } : mocks.latest, useQueryClient: () => mocks.client }));
vi.mock('../deliveries/roadRoute', async importOriginal => ({ ...await importOriginal<object>(), useRoadRoute: () => ({ data: undefined, isError: false, isFetching: false }), useTrackingClock: () => Date.now(), RouteEstimate: () => null }));
vi.mock('../food/MapCanvas', () => ({ default: (props: unknown) => { mocks.canvas(props); return <div role="region" aria-label="Delivery locations map" />; } }));
afterEach(() => { sessionStorage.clear(); cleanup(); mocks.latest.data = undefined; mocks.canvas.mockClear(); useAuth.setState({ user: null }); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('shows available markers, journey panel, route status and explicit recentering', async () => {
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (success: PositionCallback) => success({ timestamp: Date.now(), coords: { latitude: 12, longitude: 22, accuracy: 8 } } as GeolocationPosition) } });
  render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} journeyPanel={<p>Heading to pickup</p>} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  expect(screen.getByText('Heading to pickup')).toBeTruthy();
  expect(screen.getByText(/waiting for a fresh shared location/i)).toBeTruthy();
  expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 0, markers: expect.arrayContaining([expect.objectContaining({ label: 'Pickup' }), expect.objectContaining({ label: 'Destination' })]) }));
  fireEvent.click(screen.getByRole('button', { name: 'Recenter map' }));
  await waitFor(() => expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 1, recenterPoint: { lat: 12, lng: 22 } })));
});


it('keeps fresh local navigation live offline while server sharing is delayed', async () => {
  const previousUser = useAuth.getState().user;
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  const timestamp = Date.now();
  mocks.latest.data = { lat: 10, lng: 20, capturedAt: new Date(timestamp).toISOString(), accuracyM: 8, stale: false };
  let receive!: PositionCallback;
  const geo = { watchPosition: vi.fn((callback: PositionCallback) => { receive = callback; return 1; }), clearWatch: vi.fn() };
  const browser = { geolocation: geo, onLine: true };
  vi.stubGlobal('navigator', browser);
  const upload = vi.spyOn(deliveryApi, 'location').mockResolvedValue({ id: 'fix', capturedAt: new Date(timestamp).toISOString() });
  try {
    render(<VolunteerGPSProvider userId="volunteer"><Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} journeyPanel={(_, live) => <span>{live ? 'Tracking live' : 'Tracking not live'}</span>} /></VolunteerGPSProvider>);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    const rider = () => (mocks.canvas.mock.lastCall?.[0] as { markers: { kind: string; stale?: boolean }[] }).markers.find(marker => marker.kind === 'volunteer');
    expect(rider()?.stale).toBe(true);
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    const position = { timestamp, coords: { latitude: 10, longitude: 20, accuracy: 8, speed: 2, heading: 90 } } as GeolocationPosition;
    await act(async () => { receive(position); });
    await waitFor(() => expect(screen.getByText('Tracking live')).toBeTruthy());
    expect(upload).toHaveBeenCalledTimes(1);
    expect(rider()?.stale).toBe(false);
    expect(screen.getByText('Tracking live')).toBeTruthy();
    act(() => { browser.onLine = false; window.dispatchEvent(new Event('offline')); });
    expect(screen.getAllByText(/Location Sharing/).length).toBeGreaterThan(0);
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    expect(rider()?.stale).toBe(false);
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(1);
  } finally { useAuth.setState({ user: previousUser }); }
});


it('does not replace a newer GPS fix when an older upload completes', async () => {
  const previousUser = useAuth.getState().user;
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  const timestamp = Date.now();
  let receive!: PositionCallback;
  let resolveUpload!: (value: { id: string; capturedAt: string }) => void;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (callback: PositionCallback) => { receive = callback; return 1; }, clearWatch: vi.fn() } });
  const upload = vi.spyOn(deliveryApi, 'location').mockImplementation(() => new Promise(resolve => { resolveUpload = resolve; }));
  try {
    render(<VolunteerGPSProvider userId="volunteer"><Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} /></VolunteerGPSProvider>);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    const position = (latitude: number) => ({ timestamp, coords: { latitude, longitude: 20, accuracy: 8, speed: 2, heading: 90 } }) as GeolocationPosition;
    act(() => { receive(position(10)); receive(position(11)); });
    expect(upload).toHaveBeenCalledTimes(1);
    await act(async () => { resolveUpload({ id: 'fix', capturedAt: new Date(timestamp).toISOString() }); });
    await waitFor(() => expect(screen.getAllByText('Location Sharing Active').length).toBeGreaterThan(0));
    const markers = (mocks.canvas.mock.lastCall?.[0] as { markers: { kind: string; point: { lat: number } }[] }).markers;
    expect(markers.find(marker => marker.kind === 'volunteer')?.point.lat).toBe(11);
  } finally { useAuth.setState({ user: previousUser }); }
});


it('does not report live sharing when the GPS upload fails', async () => {
  const previousUser = useAuth.getState().user;
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  let receive!: PositionCallback;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (callback: PositionCallback) => { receive = callback; return 1; }, clearWatch: vi.fn() } });
  const upload = vi.spyOn(deliveryApi, 'location').mockRejectedValue(new Error('offline'));
  try {
    render(<VolunteerGPSProvider userId="volunteer"><Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} journeyPanel={(_, live) => <span>{live ? 'Tracking live' : 'Tracking not live'}</span>} /></VolunteerGPSProvider>);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    const position = { timestamp: Date.now(), coords: { latitude: 10, longitude: 20, accuracy: 8, speed: 2, heading: 90 } } as GeolocationPosition;
    await act(async () => { receive(position); });
    await waitFor(() => expect(screen.getAllByText('Location Sharing Unavailable').length).toBeGreaterThan(0));
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    const markers = (mocks.canvas.mock.lastCall?.[0] as { markers: { kind: string; stale?: boolean }[] }).markers;
    expect(markers.find(marker => marker.kind === 'volunteer')?.stale).toBe(false);
    expect(upload).toHaveBeenCalledTimes(1);
  } finally { useAuth.setState({ user: previousUser }); }
});


it('keeps marker inputs stable across renders when GPS has not changed', async () => {
  vi.stubGlobal('navigator', { onLine: true, geolocation: {} });
  const view = render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  const first = (mocks.canvas.mock.lastCall?.[0] as { markers: unknown }).markers;
  view.rerender(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} />);
  expect((mocks.canvas.mock.lastCall?.[0] as { markers: unknown }).markers).toBe(first);
});


it('ignores stale GPS readings and moves the marker for fresh simulated fixes', async () => {
  const previousUser = useAuth.getState().user;
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  let receive!: PositionCallback;
  vi.stubGlobal('navigator', { onLine: true, geolocation: { watchPosition: (callback: PositionCallback) => { receive = callback; return 1; }, clearWatch: vi.fn() } });
  const upload = vi.spyOn(deliveryApi, 'location').mockImplementation(async (_id, position) => ({ id: 'fix', capturedAt: new Date(position.timestamp).toISOString() }));
  try {
    render(<VolunteerGPSProvider userId="volunteer"><Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} /></VolunteerGPSProvider>);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    const fix = (lat: number, timestamp: number) => ({ timestamp, coords: { latitude: lat, longitude: 20, accuracy: 8, speed: 2, heading: 90 } }) as GeolocationPosition;
    await act(async () => { receive(fix(10, Date.now() - 20000)); });
    expect(upload).not.toHaveBeenCalled();
    await act(async () => { receive(fix(11, Date.now())); });
    await act(async () => { receive(fix(12, Date.now())); });
    const markers = (mocks.canvas.mock.lastCall?.[0] as { markers: { kind: string; point: { lat: number } }[] }).markers;
    expect(markers.find(marker => marker.kind === 'volunteer')?.point.lat).toBe(12);
    expect(upload).toHaveBeenCalledTimes(1);
  } finally { useAuth.setState({ user: previousUser }); }
});


it('acquires and releases the screen wake lock with location sharing', async () => {
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue({ release });
  vi.stubGlobal('navigator', { onLine: true, wakeLock: { request }, geolocation: { watchPosition: () => 1, clearWatch: vi.fn() } });
  const view = render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
  view.rerender(<Tracking id="job" routePhase="pickup" allowed={false} pickup={{ lat: 10, lng: 20 }} />);
  await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
});

it('restarts GPS after network recovery and clears the previous watcher', async () => {
  useAuth.setState({ user: { id: 'volunteer', role: 'VOLUNTEER' } as never });
  const watchPosition = vi.fn(() => 1);
  const clearWatch = vi.fn();
  const browser = { onLine: true, geolocation: { watchPosition, clearWatch } };
  vi.stubGlobal('navigator', browser);
  render(<VolunteerGPSProvider userId="volunteer"><Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} /></VolunteerGPSProvider>);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  expect(watchPosition).toHaveBeenCalledTimes(1);
  act(() => { browser.onLine = false; window.dispatchEvent(new Event('offline')); });
  act(() => { browser.onLine = true; window.dispatchEvent(new Event('online')); });
  expect(watchPosition).toHaveBeenCalledTimes(2);
  expect(clearWatch).toHaveBeenCalledTimes(1);
});

it('releases the wake lock in background and reacquires it on return', async () => {
  const original = Object.getOwnPropertyDescriptor(document, 'hidden');
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue({ release });
  vi.stubGlobal('navigator', { onLine: true, wakeLock: { request }, geolocation: { watchPosition: () => 1, clearWatch: vi.fn() } });
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} />);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    act(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    act(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  } finally {
    if (original) Object.defineProperty(document, 'hidden', original); else Reflect.deleteProperty(document, 'hidden');
  }
});

it('waits for a more accurate fresh GPS fix before recentering', async () => {
  let next!: PositionCallback;
  const clearWatch = vi.fn();
  const getCurrentPosition = vi.fn((success: PositionCallback) => success({ timestamp: Date.now(), coords: { latitude: 10, longitude: 20, accuracy: 120 } } as GeolocationPosition));
  const watchPosition = vi.fn((success: PositionCallback) => { next = success; return 7; });
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition, watchPosition, clearWatch } });
  render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  fireEvent.click(screen.getByRole('button', { name: 'Recenter map' }));
  expect(screen.getByText(/Waiting for a more precise location/)).toBeTruthy();
  expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 0 }));
  act(() => next({ timestamp: Date.now(), coords: { latitude: 12, longitude: 22, accuracy: 15 } } as GeolocationPosition));
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 1, recenterPoint: { lat: 12, lng: 22 } }));
  expect(screen.queryByText(/Waiting for a more precise location/)).toBeNull();
});

it('leaves the viewport unchanged if accuracy never improves', async () => {
  const clearWatch = vi.fn();
  vi.stubGlobal('navigator', { ...navigator, geolocation: {
    getCurrentPosition: (success: PositionCallback) => success({ timestamp: Date.now(), coords: { latitude: 10, longitude: 20, accuracy: 120 } } as GeolocationPosition),
    watchPosition: () => 7, clearWatch,
  } });
  const view = render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Recenter map' }));
  act(() => vi.advanceTimersByTime(20000));
  expect(clearWatch).toHaveBeenCalledWith(7);
  expect(screen.getByText(/GPS accuracy is about 120 metres/)).toBeTruthy();
  expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 0 }));
  view.unmount(); vi.useRealTimers();
});
it('opens assigned pickup/dropoff coordinates in Google Maps and refreshes once on return', async () => {
  const view = render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10.123456, lng: 20.654321 }} destination={{ lat: 11, lng: 21 }} />);
  const link = screen.getByRole('link', { name: 'Navigate in Google Maps' });
  let url = new URL(link.getAttribute('href')!);
  expect(url.origin).toBe('https://www.google.com');
  expect(url.searchParams.get('api')).toBe('1');
  expect(url.searchParams.get('destination')).toBe('10.123456,20.654321');
  expect(url.searchParams.get('dir_action')).toBe('navigate');
  expect(url.searchParams.has('origin')).toBe(false);
  expect(link.getAttribute('target')).toBe('_blank');
  fireEvent.click(link);
  const count = mocks.client.invalidateQueries.mock.calls.length;
  act(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('pageshow')); });
  expect(mocks.client.invalidateQueries.mock.calls.length - count).toBe(3);
  expect(sessionStorage.getItem('foodguard-navigation-return')).toBeNull();
  view.rerender(<Tracking id="job" routePhase="dropoff" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  url = new URL(screen.getByRole('link', { name: 'Navigate in Google Maps' }).getAttribute('href')!);
  expect(url.searchParams.get('destination')).toBe('11,21');
  expect(document.querySelector('.rider-map--navigation')).toBeNull();
  expect(screen.queryByRole('button', { name: /voice/i })).toBeNull();
});
it.each(['Android', 'iPhone', 'iPad'])('keeps one explicit Navigate link on %s', async userAgent => {
  vi.stubGlobal('navigator', { ...navigator, userAgent, onLine: true });
  render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 12.345678, lng: 77.123456 }} destination={{ lat: 13, lng: 78 }} />);
  const preferred = new URL(screen.getByRole('link', { name: 'Navigate in Google Maps' }).getAttribute('href')!);
  expect(screen.queryByRole('link', { name: 'Use driving directions' })).toBeNull();
  expect(screen.getAllByRole('link', { name: 'Navigate in Google Maps' })).toHaveLength(1);
  expect(preferred.searchParams.get('travelmode')).toBe('two-wheeler');
  expect(preferred.searchParams.get('destination')).toBe('12.345678,77.123456');
});
it('retains the embedded map and never redirects on page mount or delivery updates', async () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  const initialUrl = window.location.href;
  const view = render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  const count = mocks.client.invalidateQueries.mock.calls.length;
  act(() => { window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('focus')); });
  view.rerender(<Tracking id="job" routePhase="dropoff" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  expect(open).not.toHaveBeenCalled();
  expect(window.location.href).toBe(initialUrl);
  expect(sessionStorage.getItem('foodguard-navigation-return')).toBeNull();
  expect(mocks.client.invalidateQueries.mock.calls.length).toBe(count);
  expect(screen.getByRole('region', { name: 'Delivery locations map' })).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Navigate in Google Maps' })).toHaveLength(1);
});
it.each(['Android', 'Desktop'].flatMap(platform => [
  { platform, status: 'ASSIGNED', tracking: false, phase: 'pickup' as const },
  { platform, status: 'ASSIGNED', tracking: true, phase: 'pickup' as const },
  { platform, status: 'PICKED_UP', tracking: true, phase: 'dropoff' as const },
  { platform, status: 'IN_TRANSIT', tracking: true, phase: 'dropoff' as const },
]))('keeps Navigate available for $status ($phase), tracking=$tracking on $platform without GPS or a route', async ({ platform, status, tracking, phase }) => {
  vi.stubGlobal('navigator', { ...navigator, userAgent: platform, onLine: true });
  const initialUrl = window.location.href;
  render(<Tracking id="job" deliveryStatus={status} allowed={tracking} routePhase={phase} pickup={{ lat: 12.345678, lng: 77.123456 }} destination={{ lat: 13, lng: 78 }} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  const link = screen.getByRole('link', { name: 'Navigate in Google Maps' });
  expect(link.getAttribute('aria-disabled')).toBeNull();
  const url = new URL(link.getAttribute('href')!);
  expect(url.searchParams.get('destination')).toBe(phase === 'pickup' ? '12.345678,77.123456' : '13,78');
  expect(url.searchParams.get('dir_action')).toBe('navigate');
  expect(url.searchParams.has('origin')).toBe(false);
  expect(window.location.href).toBe(initialUrl);
});

