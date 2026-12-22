import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ParticipantDetail } from './Participant';

const fixture = vi.hoisted(() => ({ data: {
  id: 'delivery', status: 'ASSIGNED', quantity: '1', unit: 'KG', useBy: '2026-12-23T10:00:00Z', permittedActions: [],
  donorName: 'Donor name', recipientName: 'Recipient name', pickupAddress: 'Pickup address', dropoffAddress: 'Destination address',
  monitoringAvailability: 'UNAVAILABLE', assignment: null,
} }));
vi.mock('@tanstack/react-query', async importOriginal => ({ ...await importOriginal<object>(), useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: queryKey.includes('location') ? null : fixture.data, isPending: false, isError: false }), useMutation: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false }) }));
vi.mock('../food/shared', () => ({ Failure: () => null, More: () => null, usePages: () => ({ data: { pages: [{ data: [] }] }, isPending: false }), useConnection: () => true }));
vi.mock('../food/FoodDisplay', () => ({ FoodCard: () => null, FoodDetails: () => <div>Food</div> }));
vi.mock('./roadRoute', () => ({ useRoadRoute: () => ({}), useTrackingClock: () => Date.now(), isFreshLocation: () => false, RouteEstimate: () => null }));
afterEach(cleanup);

it('renders readable pickup, destination and manual monitoring labels', () => {
  render(<MemoryRouter initialEntries={['/orphanage/deliveries/delivery']}><Routes><Route path="/orphanage/deliveries/:id" element={<ParticipantDetail role="orphanage" />} /></Routes></MemoryRouter>);
  expect(screen.getByText('Pickup - Donor name')).toBeTruthy();
  expect(screen.getByText('Destination - Recipient name')).toBeTruthy();
  expect(screen.getByText('No device paired - Manual verification')).toBeTruthy();
});
