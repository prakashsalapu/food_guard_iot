import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ParticipantDetail } from './Participant';

const fixture = vi.hoisted(() => ({ data: {
  id: 'delivery', status: 'ASSIGNED', quantity: '1', unit: 'KG', useBy: '2026-12-23T10:00:00Z', permittedActions: [],
  donorName: 'Donor name', recipientName: 'Recipient name', pickupAddress: 'Pickup address', dropoffAddress: 'Destination address',
  monitoringAvailability: 'UNAVAILABLE', assignment: null,
  progress: { current: 'ASSIGNED', phase: 'ASSIGNED', label: 'Accepted', timestamp: null, events: [], steps: [{ id: 'ASSIGNED', label: 'Accepted', state: 'completed', timestamp: '2026-12-22T10:00:00Z' }, { id: 'IN_TRANSIT', label: 'In transit', state: 'active', timestamp: null }, { id: 'DELIVERED', label: 'Delivered', state: 'pending', timestamp: null }] },
} }));
vi.mock('@tanstack/react-query', async importOriginal => ({ ...await importOriginal<object>(), useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey.includes('location') ? null : fixture.data, isPending: false, isError: false }), useMutation: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false }) }));
vi.mock('../food/shared', () => ({ Failure: () => null, More: () => null, usePages: () => ({ data: { pages: [{ data: [] }] }, isPending: false }), useConnection: () => true }));
vi.mock('../food/FoodDisplay', () => ({ FoodCard: () => null, FoodDetails: () => <div>Food</div> }));
vi.mock('./roadRoute', () => ({ useRoadRoute: () => ({}), useTrackingClock: () => Date.now(), isFreshLocation: () => false, arrivalEstimate: () => null, GoogleMapsAttribution: () => null }));
afterEach(cleanup);

it('renders readable pickup, destination and manual monitoring labels', () => {
  render(<MemoryRouter initialEntries={['/orphanage/deliveries/delivery']}><Routes><Route path="/orphanage/deliveries/:id" element={<ParticipantDetail role="orphanage" />} /></Routes></MemoryRouter>);
  expect(screen.getByText('Donor name')).toBeTruthy();
  expect(screen.getByText('Recipient name')).toBeTruthy();
  expect(screen.getByText('No device paired - Manual verification')).toBeTruthy();
});


it.each(['donor', 'orphanage', 'admin'] as const)('places one activity timeline immediately after the map for %s', role => {
  render(<MemoryRouter initialEntries={[`/${role}/deliveries/delivery`]}><Routes><Route path="/:role/deliveries/:id" element={<ParticipantDetail role={role} />} /></Routes></MemoryRouter>);
  const map = screen.getByRole('region', { name: 'Delivery map' });
  const activity = screen.getByRole('heading', { name: 'Delivery activity' });
  expect(map.nextElementSibling?.contains(activity)).toBe(true);
  expect(screen.getAllByRole('region', { name: 'Delivery progress' })).toHaveLength(1);
  expect(screen.getByText('In transit').closest('li')?.getAttribute('aria-current')).toBe('step');
  expect(document.querySelector('time')?.dateTime).toBe('2026-12-22T10:00:00Z');
});

it.each(['donor', 'orphanage', 'admin'] as const)('uses the shared delivery food card for %s', role => {
  render(<MemoryRouter initialEntries={[`/${role}/deliveries/delivery`]}><Routes><Route path="/:role/deliveries/:id" element={<ParticipantDetail role={role} />} /></Routes></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Food details' }).closest('section')?.classList.contains('rider-food-card')).toBe(true);
});
