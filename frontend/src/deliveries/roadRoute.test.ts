import { expect, it } from 'vitest';
import { arrivalEstimate } from './roadRoute';

it('expires live ETA and rejects pickup-based, invalid and elapsed estimates', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const route = { source: 'volunteer', calculatedAt: new Date(now).toISOString(), durationSeconds: 180 };
  expect(arrivalEstimate(route, now)?.getTime()).toBe(now + 180000);
  expect(arrivalEstimate(route, now + 60000)).toBeNull();
  expect(arrivalEstimate({ ...route, source: 'pickup' }, now)).toBeNull();
  expect(arrivalEstimate({ ...route, calculatedAt: 'invalid' }, now)).toBeNull();
  expect(arrivalEstimate({ ...route, durationSeconds: 0 }, now)).toBeNull();
});
