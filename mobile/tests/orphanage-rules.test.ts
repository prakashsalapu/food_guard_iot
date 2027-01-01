import assert from 'node:assert/strict';
import { test } from 'node:test';
// Node's native TypeScript runner requires the explicit extension.
import { canCancelReservation, canRequestFood } from '../src/lib/orphanage-rules.ts';

test('food requests require an available, unexpired, eligible donation', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const lot = { status: 'AVAILABLE', useBy: '2026-01-01T13:00:00Z' };
  assert.equal(canRequestFood(lot, now), true);
  assert.equal(canRequestFood({ ...lot, status: 'RESERVED' }, now), false);
  assert.equal(canRequestFood({ ...lot, availability: 'ALREADY_RESERVED' }, now), false);
  assert.equal(canRequestFood({ ...lot, useBy: 'invalid' }, now), false);
  assert.equal(canRequestFood(lot, Date.parse(lot.useBy)), false);
});
test('reservation cancellation requires an accepted request and pre-pickup delivery', () => {
  assert.equal(canCancelReservation('ACCEPTED', 'AWAITING_CLAIM'), true);
  assert.equal(canCancelReservation('ACCEPTED', 'ASSIGNED'), true);
  assert.equal(canCancelReservation('ACCEPTED', 'PICKED_UP'), false);
  assert.equal(canCancelReservation('CANCELLED', 'ASSIGNED'), false);
  assert.equal(canCancelReservation('ACCEPTED'), false);
});
