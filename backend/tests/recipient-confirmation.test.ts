import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { demoChallenge } from '../src/deliveries/schemas.js';
test('recipient confirmation requires inspection acknowledgement without written notes', () => {
  assert.equal(demoChallenge.safeParse({ manualSafetyConfirmed: true }).success, true);
  assert.equal(demoChallenge.safeParse({ manualSafetyConfirmed: false }).success, false);
  assert.equal(demoChallenge.safeParse({}).success, false);
  assert.equal(demoChallenge.safeParse({ manualSafetyConfirmed: true, inspection: 'Inspected food' }).success, true);
});
