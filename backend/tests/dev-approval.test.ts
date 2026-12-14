import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationalEligibility } from '../src/auth/eligibility.js';
import { env } from '../src/config/env.js';

test('development approval bypass allows verified pending public roles only', () => {
  for (const role of ['DONOR', 'VOLUNTEER', 'ORPHANAGE']) {
    assert.equal(operationalEligibility({ role, approval: 'PENDING', verified: true }, true), true);
    assert.equal(operationalEligibility({ role, approval: 'PENDING', verified: true }, false), false);
    assert.equal(operationalEligibility({ role, approval: 'PENDING', verified: false }, true), false);
    assert.equal(operationalEligibility({ role, approval: 'SUSPENDED', verified: true }, true), false);
  }
  assert.equal(operationalEligibility({ role: 'ADMIN', approval: 'PENDING', verified: true }, true), false);
  assert.equal(operationalEligibility({ role: 'DONOR', approval: 'APPROVED', verified: true }, false), true);
});

test('default eligibility follows the validated local configuration', () => {
  assert.equal(operationalEligibility({ role: 'DONOR', approval: 'PENDING', verified: true }), env.DEV_SKIP_APPROVAL);
});
