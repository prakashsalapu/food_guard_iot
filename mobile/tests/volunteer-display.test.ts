import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hideUnclaimedPickup, matchingActiveDelivery } from '../src/lib/volunteer-display.ts';

test('unclaimed volunteer cards do not expose pickup addresses', () => {
  assert.equal(hideUnclaimedPickup('AWAITING_CLAIM'), true);
  assert.equal(hideUnclaimedPickup('ASSIGNED', 'ALREADY_ASSIGNED'), true);
  assert.equal(hideUnclaimedPickup('ASSIGNED'), false);
});

test('dashboard never displays a previous assignment as the current delivery', () => {
  const delivery = { id: 'first', assignment: { code: 'device' } };
  assert.equal(matchingActiveDelivery('first', delivery), delivery);
  assert.equal(matchingActiveDelivery('second', delivery), undefined);
  assert.equal(matchingActiveDelivery(undefined, delivery), undefined);
});
