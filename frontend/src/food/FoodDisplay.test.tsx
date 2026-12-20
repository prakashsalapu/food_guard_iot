import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FoodCard, FoodDetails } from './FoodDisplay';
const published = { description: 'Biryani', category: 'COOKED', quantity: '10', unit: 'KG', foodTags: ['Cooked Food'], allergens: ['MILK', 'UNKNOWN'], preparedAt: '2026-12-17T12:43:00Z', useBy: '2026-12-18T14:43:00Z', status: 'IN_TRANSIT', distanceM: 1600 };
const legacy = { ...published, storageHistory: 'Chilled in sealed containers' };
afterEach(() => { cleanup(); vi.useRealTimers(); });
it('grays out cards as their use-by time passes and honors expired status', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-18T14:42:59Z'));
  const view = render(<MemoryRouter><FoodCard food={published} /></MemoryRouter>);
  expect(view.container.querySelector('.food-display--expired')).toBeNull();
  expect(view.container.querySelector('.food-card-expired-notice')).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  expect(view.container.querySelector('.food-display--expired')).toBeTruthy();
  expect(screen.getByText('Use-by passed')).toBeTruthy();
  view.rerender(<MemoryRouter><FoodDetails food={{ ...published, status: 'EXPIRED', useBy: '2099-01-01T00:00:00Z' }} /></MemoryRouter>);
  expect(view.container.querySelector('.food-display--expired')).toBeTruthy();
});
it('keeps historical allergen and storage declarations out of the details UI', () => {
  render(<MemoryRouter><FoodDetails food={legacy} /></MemoryRouter>);
  expect(screen.queryByText('Donor-declared allergens')).toBeNull();
  expect(screen.queryByText('Storage history')).toBeNull();
  expect(screen.queryByText('Chilled in sealed containers')).toBeNull();
});
it.each(['donor', 'orphanage', 'volunteer', 'admin'])('preserves donor information and exact destination for %s', role => {
  render(<MemoryRouter><FoodCard food={legacy} href={`/${role}/deliveries/exact-delivery`} /></MemoryRouter>);
  for (const text of ['Biryani', 'Cooked', '10 kg', 'Cooked Food', 'In transit', '1.6 km away']) expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'View details' }).getAttribute('href')).toBe(`/${role}/deliveries/exact-delivery`);
  expect(screen.queryByText('Contains: Milk')).toBeNull();
  expect(screen.queryByText('Allergens')).toBeNull();
  expect(screen.queryByText('Storage history')).toBeNull();
  expect(screen.queryByText('Chilled in sealed containers')).toBeNull();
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
