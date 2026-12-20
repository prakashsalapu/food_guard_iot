import { describe, expect, it } from 'vitest';
import { formatPickupLocation } from './pickup-location';

describe('formatPickupLocation', () => {
  it.each([
    ['Pedderu Right Main Canal, Ravipalem - 531025, AP, India', 'Ravipalem'],
    ['AY Sweets & Bakery, Service Road, Sanghivalasa, Tagarapuvalasa', 'Sanghivalasa'],
    ['ANITS ACADEMIC BLOCK, Tallavalasa - 531162', 'Tallavalasa'],
    ['North entrance', 'North entrance'],
    ['Somewhere, Another place, India', 'Somewhere, Another place, India'],
    ['42 Main Street, Near the market', '42 Main Street, Near the market'],
    ['Shop 12, Andhra Pradesh, India', 'Shop 12, Andhra Pradesh, India'],
    ['Shop 12, 531162, India', 'Shop 12, 531162, India'],
    ['Shop 12, Suburb: Brookfield, India', 'Brookfield'],
    ['', 'Location not provided'],
    ['   ', 'Location not provided'],
  ])('formats %s', (input, expected) => expect(formatPickupLocation(input)).toBe(expected));

  it('prioritizes available structured localities', () => {
    expect(formatPickupLocation('Complete address', { city: 'City Name', village: 'Village Name' })).toBe('Village Name');
    expect(formatPickupLocation('Complete address', { suburb: 'Suburb Name', town: 'Town Name' })).toBe('Suburb Name');
  });
});
