import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationalEligibility } from '../src/auth/eligibility.js';

test('public participants can operate before email verification, unless suspended', () => {
  for (const role of ['DONOR', 'VOLUNTEER', 'ORPHANAGE']) {
    assert.equal(operationalEligibility({ role, approval: 'PENDING', verified: true }), true);
    assert.equal(operationalEligibility({ role, approval: 'APPROVED', verified: true }), true);
    assert.equal(operationalEligibility({ role, approval: 'PENDING', verified: false }), false);
    assert.equal(operationalEligibility({ role, approval: 'APPROVED', verified: false }), true);
    assert.equal(operationalEligibility({ role, approval: 'SUSPENDED', verified: true }), false);
  }
});

test('administrators still require separate provisioning and active status', () => {
  assert.equal(operationalEligibility({ role: 'ADMIN', approval: 'PENDING', verified: true }), false);
  assert.equal(operationalEligibility({ role: 'ADMIN', approval: 'APPROVED', verified: true }), true);
  assert.equal(operationalEligibility({ role: 'ADMIN', approval: 'SUSPENDED', verified: true }), false);
});
