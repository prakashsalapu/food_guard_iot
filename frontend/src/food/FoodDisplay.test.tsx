import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FoodCard, FoodDetails, type FoodDisplayData } from './FoodDisplay';
const published: FoodDisplayData = { description: 'Biryani', category: 'RICE_BIRYANI', quantity: '10', unit: 'KG', foodTags: ['Cooked Food'], allergens: ['MILK', 'UNKNOWN'], preparedAt: '2026-12-17T12:43:00Z', useBy: '2026-12-18T14:43:00Z', status: 'IN_TRANSIT', distanceM: 1600 };
afterEach(cleanup);
it.each([
  { allergens: ['UNKNOWN'], expected: 'Unknown — allergen information unavailable' },
  { allergens: [], expected: 'Unknown — allergen information unavailable' },
  { allergens: ['NONE'], expected: 'None declared by donor' },
  { allergens: ['MILK'], expected: 'Milk' },
])('distinguishes allergen declarations: $expected', ({ allergens, expected }) => {
  render(<MemoryRouter><FoodDetails food={{ ...published, allergens, storageHistory: 'Chilled in sealed containers' }} /></MemoryRouter>);
  expect(screen.getByText(expected)).toBeTruthy();
  expect(screen.getByText('Chilled in sealed containers')).toBeTruthy();
});
it.each(['donor', 'orphanage', 'volunteer', 'admin'])('preserves donor information and exact destination for %s', role => {
  render(<MemoryRouter><FoodCard food={published} href={`/${role}/deliveries/exact-delivery`} /></MemoryRouter>);
  for (const text of ['Biryani', 'Rice & Biryani', '10 kg', 'Cooked Food', 'In transit', '1.6 km away', 'Contains: Milk']) expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'View details' }).getAttribute('href')).toBe(`/${role}/deliveries/exact-delivery`);
  expect(screen.queryByText('Allergens')).toBeNull();
  expect(screen.queryByText('Storage history')).toBeNull();
});
it('preserves actual status alongside expiry and safety warning', () => {
  render(<MemoryRouter><FoodDetails food={{ ...published, useBy: '2000-01-01T00:00:00Z', status: 'HOLD' }} /></MemoryRouter>);
  expect(screen.getByText('On Hold')).toBeTruthy();
  expect(screen.getByText('Declared use-by time passed')).toBeTruthy();
  expect(screen.getByText('Food safety verification required before distribution.')).toBeTruthy();
});
it('only shows authorized pickup data and supplied actions', () => {
  const view = render(<MemoryRouter><FoodDetails food={published}><button>Verify pickup</button></FoodDetails></MemoryRouter>);
  expect(screen.queryByText('Pickup')).toBeNull();
  expect(screen.getByRole('button', { name: 'Verify pickup' })).toBeTruthy();
  view.rerender(<MemoryRouter><FoodDetails food={{ ...published, pickupAddress: 'Authorized pickup address' }} /></MemoryRouter>);
  expect(screen.getByText('Authorized pickup address')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
