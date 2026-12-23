import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Tracking } from './Tracking';
import { deliveryApi } from './api';
import { useAuth } from '../auth/store';

const mocks = vi.hoisted(() => ({ canvas: vi.fn(), latest: { data: undefined as unknown, error: null, isError: false, isFetching: false, refetch: vi.fn() } }));
vi.mock('@tanstack/react-query', async importOriginal => ({ ...await importOriginal<object>(), useQuery: () => mocks.latest }));
vi.mock('../deliveries/roadRoute', async importOriginal => ({ ...await importOriginal<object>(), useRoadRoute: () => ({ data: undefined, isError: false, isFetching: false }), useTrackingClock: () => Date.now(), RouteEstimate: () => null }));
vi.mock('../food/MapCanvas', () => ({ default: (props: unknown) => { mocks.canvas(props); return <div role="region" aria-label="Delivery locations map" />; } }));
afterEach(() => { cleanup(); mocks.latest.data = undefined; mocks.canvas.mockClear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('shows available markers, journey panel, route status and explicit recentering', async () => {
  vi.stubGlobal('navigator', { ...navigator, geolocation: {} });
  render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} journeyPanel={<p>Heading to pickup</p>} />);
  await screen.findByRole('region', { name: 'Delivery locations map' });
  expect(screen.getByText('Heading to pickup')).toBeTruthy();
  expect(screen.getByText(/waiting for a fresh shared location/i)).toBeTruthy();
  expect(screen.getByText(/Turn-by-turn instructions are not available/i)).toBeTruthy();
  expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 0, markers: expect.arrayContaining([expect.objectContaining({ label: 'Pickup' }), expect.objectContaining({ label: 'Destination' })]) }));
  fireEvent.click(screen.getByRole('button', { name: 'Recenter map' }));
  await waitFor(() => expect(mocks.canvas).toHaveBeenLastCalledWith(expect.objectContaining({ recenterRequest: 1 })));
});


it('marks a recent last-shared fix stale when sharing is off, and live only after a successful current upload', async () => {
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
    render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} journeyPanel={(_, live) => <span>{live ? 'Tracking live' : 'Tracking not live'}</span>} />);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    const rider = () => (mocks.canvas.mock.lastCall?.[0] as { markers: { kind: string; stale?: boolean }[] }).markers.find(marker => marker.kind === 'volunteer');
    expect(rider()?.stale).toBe(true);
    expect(screen.getByText('Location sharing off')).toBeTruthy();
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Start sharing location' })[0]!);
    expect(screen.getByText('Location sharing waiting for GPS')).toBeTruthy();
    const position = { timestamp, coords: { latitude: 10, longitude: 20, accuracy: 8, speed: 2, heading: 90 } } as GeolocationPosition;
    await act(async () => { receive(position); });
    await waitFor(() => expect(screen.getByText('Location sharing on')).toBeTruthy());
    expect(upload).toHaveBeenCalledTimes(1);
    expect(rider()?.stale).toBe(false);
    expect(screen.getByText('Tracking live')).toBeTruthy();
    act(() => { browser.onLine = false; window.dispatchEvent(new Event('offline')); });
    expect(screen.getByText('Location sharing paused')).toBeTruthy();
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    expect(rider()?.stale).toBe(true);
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
    render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} />);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Start sharing location' })[0]!);
    const position = (latitude: number) => ({ timestamp, coords: { latitude, longitude: 20, accuracy: 8, speed: 2, heading: 90 } }) as GeolocationPosition;
    act(() => { receive(position(10)); receive(position(11)); });
    expect(upload).toHaveBeenCalledTimes(1);
    await act(async () => { resolveUpload({ id: 'fix', capturedAt: new Date(timestamp).toISOString() }); });
    await waitFor(() => expect(screen.getByText('Location sharing on')).toBeTruthy());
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
    render(<Tracking id="job" routePhase="pickup" allowed pickup={{ lat: 10, lng: 20 }} journeyPanel={(_, live) => <span>{live ? 'Tracking live' : 'Tracking not live'}</span>} />);
    await screen.findByRole('region', { name: 'Delivery locations map' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Start sharing location' })[0]!);
    const position = { timestamp: Date.now(), coords: { latitude: 10, longitude: 20, accuracy: 8, speed: 2, heading: 90 } } as GeolocationPosition;
    await act(async () => { receive(position); });
    await waitFor(() => expect(screen.getByText('Location sharing unavailable')).toBeTruthy());
    expect(screen.getByText('Tracking not live')).toBeTruthy();
    const markers = (mocks.canvas.mock.lastCall?.[0] as { markers: { kind: string; stale?: boolean }[] }).markers;
    expect(markers.find(marker => marker.kind === 'volunteer')?.stale).toBe(true);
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
