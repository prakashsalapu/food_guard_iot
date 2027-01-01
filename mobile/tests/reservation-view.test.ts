import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reservationPath } from '../src/lib/reservation-view.ts';
test('allocated reservations use the dedicated backend filter while history retains status filters', () => {
  assert.equal(reservationPath('allocated', 'CANCELLED'), '/v1/requests?limit=12&allocated=true');
  assert.equal(reservationPath('history', 'ACCEPTED'), '/v1/requests?limit=12&status=ACCEPTED');
  assert.equal(reservationPath('requests', ''), '/v1/requests?limit=12');
});
