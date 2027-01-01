import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orphanageRequestsPath, validRequirementInputs } from '../src/lib/orphanage-requirements.ts';

test('dashboard requests follow the requirements feature flag', () => {
  assert.equal(orphanageRequestsPath(true), '/v1/food-requirements?summary=true&sort=latest');
  assert.equal(orphanageRequestsPath(false), '/v1/requests');
});

test('food requests require a valid future deadline and valid quantity', () => {
  const now = Date.now();
  const future = new Date(now + 60000);
  assert.equal(validRequirementInputs('5', 'SERVING', future, now), true);
  assert.equal(validRequirementInputs('1.5', 'KG', future, now), true);
  assert.equal(validRequirementInputs('1.5', 'SERVING', future, now), false);
  assert.equal(validRequirementInputs('0', 'KG', future, now), false);
  assert.equal(validRequirementInputs('5', 'KG', undefined, now), false);
  assert.equal(validRequirementInputs('5', 'KG', new Date('invalid'), now), false);
  assert.equal(validRequirementInputs('5', 'KG', new Date(now - 1), now), false);
});
