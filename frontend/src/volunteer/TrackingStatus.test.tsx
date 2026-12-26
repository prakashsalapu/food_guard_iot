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
  const url = new URL(screen.getByRole('link', { name: 'Navigate in Google Maps' }).getAttribute('href')!);
  expect(url.searchParams.get('origin')).toBe('10,20');
  expect(url.searchParams.get('destination')).toBe('11,21');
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
  expect(screen.getAllByText(/GPS stale/).length).toBeGreaterThan(0);
  expect(new URL(screen.getByRole('link', { name: 'Navigate in Google Maps' }).getAttribute('href')!).searchParams.has('origin')).toBe(false);
  expect(screen.queryByText('Live GPS')).toBeNull();
});

it('keeps a fresh device fix live while its upload acknowledgement is old', () => {
  gps.capturedAt = new Date().toISOString(); gps.sent = new Date(Date.now() - 60000).toISOString(); gps.accuracyM = 10; gps.sharing = false;
  render(<Tracking id="job" allowed routePhase="dropoff" pickup={{ lat: 10, lng: 20 }} destination={{ lat: 11, lng: 21 }} />);
  expect(screen.getAllByText('Live GPS').length).toBeGreaterThan(0);
  expect(screen.getByText('Location sharing delayed')).toBeTruthy();
  gps.sharing = true;
});
it('shows mandatory location status for Accepted before heading without sharing controls', () => {
  gps.capturedAt = gps.sent = new Date().toISOString(); gps.accuracyM = 10;
  render(<Tracking id="job" deliveryStatus="ASSIGNED" allowed={false} routePhase="pickup" pickup={{ lat: 10, lng: 20 }} />);
  const status = screen.getByRole('status', { name: 'Location sharing' });
  expect(status.textContent).toContain('Location Sharing Active');
  expect(status.querySelector('button,input')).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.queryByText('Location sharing may pause while Google Maps is open.')).toBeNull();
});
it('prioritizes denied permission over a recently cached position', () => {
  gps.capturedAt = gps.sent = new Date().toISOString(); gps.message = 'Location permission denied. Enable location access in browser settings.';
  render(<Tracking id="job" allowed routePhase="pickup" pickup={{ lat: 10, lng: 20 }} />);
  expect(screen.getByRole('status', { name: 'Location sharing' }).textContent).toContain('Location Sharing Unavailable');
  expect(screen.queryByText('Live GPS')).toBeNull();
  gps.message = 'Live GPS';
});
it.each([
  { message: 'Reconnecting GPS', age: 1000, accuracy: 5, expected: 'Acquiring GPS' },
  { message: 'Live GPS', age: 1000, accuracy: 75, expected: 'Low accuracy' },
  { message: 'GPS unavailable', age: 30000, accuracy: 5, expected: 'GPS unavailable' },
])('reports $expected without interactive sharing controls', ({ message, age, accuracy, expected }) => {
  gps.message = message; gps.capturedAt = new Date(Date.now() - age).toISOString(); gps.accuracyM = accuracy;
  render(<Tracking id="job" deliveryStatus="ASSIGNED" allowed={false} routePhase="pickup" pickup={{ lat: 10, lng: 20 }} />);
  const indicator = screen.getByRole('status', { name: 'Location sharing' });
  expect(indicator.textContent).toContain(message === 'Live GPS' ? 'Location Sharing Active' : 'Location Sharing Unavailable');
  expect(indicator.querySelector('button,input,[role="switch"]')).toBeNull();
  if (expected !== 'Live') expect(screen.queryByText('Live GPS')).toBeNull();
  gps.message = 'Live GPS';
});
