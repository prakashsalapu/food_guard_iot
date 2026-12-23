import { expect, it } from 'vitest';
import { arrivalEstimate, isFreshLocation } from './roadRoute';

it('expires live ETA and rejects pickup-based, invalid and elapsed estimates', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const route = { source: 'volunteer', calculatedAt: new Date(now).toISOString(), locationCapturedAt: new Date(now).toISOString(), durationSeconds: 180 };
  expect(arrivalEstimate(route, now)?.getTime()).toBe(now + 180000);
  expect(arrivalEstimate(route, now + 60000)).toBeNull();
  expect(arrivalEstimate({ ...route, source: 'pickup' }, now)).toBeNull();
  expect(arrivalEstimate({ ...route, locationCapturedAt: undefined }, now)).toBeNull();
  expect(arrivalEstimate({ ...route, calculatedAt: 'invalid' }, now)).toBeNull();
  expect(arrivalEstimate({ ...route, durationSeconds: 0 }, now)).toBeNull();
});
it('rejects recently calculated routes based on an already stale GPS capture', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  expect(isFreshLocation(new Date(now - 60001).toISOString(), now)).toBe(false);
  expect(isFreshLocation('invalid', now)).toBe(false);
  expect(arrivalEstimate({ source: 'volunteer', calculatedAt: new Date(now).toISOString(), locationCapturedAt: new Date(now - 60001).toISOString(), durationSeconds: 300 }, now)).toBeNull();
});
