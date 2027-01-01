import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canWithdrawDonation, donationWriteTarget } from '../src/lib/donation-editor.ts';

test('donation publication, edits and fulfilment use their existing contracts', () => {
  assert.deepEqual(donationWriteTarget(undefined), { path: '/v1/donations', method: 'POST' });
  assert.deepEqual(donationWriteTarget({ id: 'lot-1', version: 7 }), { path: '/v1/donations/lot-1', method: 'PATCH', expectedVersion: 7 });
  assert.deepEqual(donationWriteTarget(undefined, 'request-1'), { path: '/v1/food-requirements/request-1/fulfil', method: 'POST' });
});

test('only available or reserved donations before expiry can be withdrawn', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  assert.equal(canWithdrawDonation('AVAILABLE', '2026-01-01T13:00:00Z', now), true);
  assert.equal(canWithdrawDonation('RESERVED', '2026-01-01T13:00:00Z', now), true);
  assert.equal(canWithdrawDonation('IN_DELIVERY', '2026-01-01T13:00:00Z', now), false);
  assert.equal(canWithdrawDonation('AVAILABLE', '2026-01-01T12:00:00Z', now), false);
  assert.equal(canWithdrawDonation('AVAILABLE', 'invalid', now), false);
});
