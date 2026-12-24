import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const user = { id: '11111111-1111-4111-8111-111111111111', email: 'person@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: null as Date | null, policy_accepted_at: new Date(), password_hash: 'hash', password_policy_version: 0 };
let issued = 0;
const tx = {
  user: { update: async () => { user.password_policy_version = 1; return user; } },
  session: { updateMany: async () => ({}), create: async () => { issued++; return { id: 'session-id' }; } },
  $queryRaw: async () => [],
};
const database = { user: { findFirst: async () => user }, $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) };
mock.module('bcrypt', { defaultExport: { compare: async (value: string) => value !== 'incorrect', hash: async () => 'hash' } });
mock.module('../src/auth/repository.js', { namedExports: { db: () => database, lockedUser: async () => user, createProfile: async () => {}, readProfile: async () => null, profilePoint: async () => {}, lockSessionFamily: async () => {} } });
mock.module('../src/auth/security.js', { namedExports: { csrfFor: () => 'csrf', digest: () => 'digest', newRefresh: () => 'token', refreshLifetimeMs: 1000, signAccess: () => 'access' } });
mock.module('../src/auth/signup-verification.js', { namedExports: { consumeVerification: async () => ({}) } });
mock.module('../src/auth/password-policy.js', { namedExports: { passwordFormatError: (value: string) => value === 'weak' ? 'Weak' : null, passwordIsCompromised: async (value: string) => value === 'compromised', validatePassword: async () => {} } });
mock.module('../src/auth/email-policy.js', { namedExports: { isDisposableEmail: () => false, revokeDisposableAccount: async () => {} } });
mock.module('../src/notifications/matching.js', { namedExports: { notifyAvailableFood: async () => {}, notifyAvailableTasks: async () => {} } });
const { login } = await import('../src/auth/service.js');

test('weak or compromised passwords require reset only after credential verification', async () => {
  await assert.rejects(login(user.email, 'incorrect'), /invalid credentials/i);
  await assert.rejects(login(user.email, 'weak'), /reset your password/i);
  await assert.rejects(login(user.email, 'compromised'), /reset your password/i);
  assert.equal(issued, 0);
  await login(user.email, 'strong');
  assert.equal(user.password_policy_version, 1);
  assert.equal(issued, 1);
});

test('unverified accounts can sign in without changing their verification status; suspension still blocks login', async () => {
  const result = await login(user.email, 'strong');
  assert.equal(result.data.user.verified, false);
  assert.equal(result.data.user.verificationRequired, false);
  assert.equal(user.verified_at, null);
  user.approval = 'SUSPENDED';
  await assert.rejects(login(user.email, 'strong'), /invalid credentials/i);
  user.approval = 'APPROVED';
});
