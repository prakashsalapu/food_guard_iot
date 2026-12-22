import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Tracking } from './Tracking';

const mocks = vi.hoisted(() => ({ canvas: vi.fn(), latest: { data: undefined as unknown, error: null, isError: false, isFetching: false, refetch: vi.fn() } }));
vi.mock('@tanstack/react-query', async importOriginal => ({ ...await importOriginal<object>(), useQuery: () => mocks.latest }));
vi.mock('../deliveries/roadRoute', () => ({ useRoadRoute: () => ({ data: undefined, isError: false, isFetching: false }), useTrackingClock: () => Date.now(), isFreshLocation: () => false, RouteEstimate: () => null }));
vi.mock('../food/MapCanvas', () => ({ default: (props: unknown) => { mocks.canvas(props); return <div role="region" aria-label="Delivery locations map" />; } }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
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
