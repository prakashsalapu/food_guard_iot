/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canEnterRoleWorkspace, isStoredRefreshToken, launchState, requiresEmailVerification } from '../src/lib/launch-state.ts';

test('launch waits for session restoration and retains its retry state on network errors', () => {
  assert.equal(launchState(true, null, false), 'loading');
  assert.equal(launchState(false, 'offline', false), 'retry');
  assert.equal(launchState(false, null, false), 'login');
  assert.equal(launchState(false, null, true), 'signed-in');
  assert.equal(launchState(false, 'offline', true), 'signed-in');
});

test('malformed stored refresh tokens are rejected before a refresh request', () => {
  assert.equal(isStoredRefreshToken('bad-token'), false);
  assert.equal(isStoredRefreshToken('a'.repeat(43)), true);
  assert.equal(isStoredRefreshToken('!'.repeat(43)), false);
});

test('email verification gate respects the explicit server policy', () => {
  assert.equal(requiresEmailVerification({ verified: false }), true);
  assert.equal(requiresEmailVerification({ verified: false, verificationRequired: false }), false);
  assert.equal(requiresEmailVerification({ verified: true }), false);
});

test('role workspaces require an eligible, verified account and accepted policy', () => {
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER']) {
    const user = { role, approval: 'PENDING', verified: true };
    assert.equal(canEnterRoleWorkspace(user), true);
    assert.equal(canEnterRoleWorkspace({ ...user, approval: 'SUSPENDED', operational: true }), false);
    assert.equal(canEnterRoleWorkspace({ ...user, operational: false }), false);
    assert.equal(canEnterRoleWorkspace({ ...user, verified: false }), false);
    assert.equal(canEnterRoleWorkspace({ ...user, policyAccepted: false }), false);
  }
  assert.equal(canEnterRoleWorkspace({ role: 'ADMIN', approval: 'APPROVED', verified: true }), true);
  assert.equal(canEnterRoleWorkspace({ role: 'ADMIN', approval: 'PENDING', verified: true }), false);
  assert.equal(canEnterRoleWorkspace({ role: 'UNKNOWN', approval: 'APPROVED', verified: true }), false);
  assert.equal(canEnterRoleWorkspace({ role: 'DONOR', approval: 'PENDING', verified: false, verificationRequired: false, operational: true }), true);
  assert.equal(canEnterRoleWorkspace({ role: 'DONOR', approval: 'PENDING', verified: false, verificationRequired: false, operational: false }), false);
  assert.equal(canEnterRoleWorkspace({ role: 'VOLUNTEER', approval: 'PENDING', verified: false, verificationRequired: false, operational: true }), false);
});
