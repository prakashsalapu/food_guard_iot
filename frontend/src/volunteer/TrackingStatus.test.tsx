import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Tracking } from './Tracking';
const gps = vi.hoisted(() => ({ id: 'job', point: { lat: 10, lng: 20 }, accuracyM: 10, capturedAt: '', sent: '', sharing: true, message: 'Live GPS' }));
vi.mock('./VolunteerGPS', () => ({ useVolunteerGPS: () => gps }));
vi.mock('@tanstack/react-query', async original => ({ ...await original<object>(), useQuery: () => ({ data: undefined, error: null, isError: false }), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../deliveries/roadRoute', async original => ({ ...await original<object>(), useRoadRoute: () => ({ data: undefined, isError: false }), useTrackingClock: () => Date.now(), RouteEstimate: () => null }));
vi.mock('../food/MapCanvas', () => ({ default: () => <div>Map</div> }));
afterEach(cleanup);
it('distinguishes a live GPS fix from an unavailable route', () => {
  gps.capturedAt = gps.sent = new Date().toISOString(); gps.accuracyM = 10;
  render(<Tracking id="job" allowed routePhase="dropoff" pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  expect(screen.getAllByText('Live GPS').length).toBeGreaterThan(0);
  expect(screen.queryByText('Finding route')).toBeNull();
  expect(screen.queryByText('GPS unavailable')).toBeNull();
});
it('reports low accuracy without claiming GPS is unavailable', () => {
  gps.capturedAt = gps.sent = new Date().toISOString(); gps.accuracyM = 75;
  render(<Tracking id="job" allowed routePhase="dropoff" pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  expect(screen.getAllByText('GPS accuracy low').length).toBeGreaterThan(0);
  expect(screen.queryByText('Live GPS')).toBeNull();
});
it('does not call an expired upload live', () => {
  gps.capturedAt = gps.sent = new Date(Date.now() - 20000).toISOString(); gps.accuracyM = 10;
  render(<Tracking id="job" allowed routePhase="dropoff" pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  expect(screen.getAllByText('GPS unavailable').length).toBeGreaterThan(0);
  expect(screen.queryByText('Live GPS')).toBeNull();
});
