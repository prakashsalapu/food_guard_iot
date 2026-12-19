import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

class TestAuthError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const user: { id: string; email: string; approval: string; verified_at: Date | null; password_hash: string | null; password_policy_version: number } = { id: 'u', email: 'person@gmail.com', approval: 'APPROVED', verified_at: new Date(), password_hash: 'hash', password_policy_version: 0 };
let issued = 0;
const tx = {
  googleFlow: { updateMany: async () => ({ count: 1 }), deleteMany: async () => ({ count: 1 }) },
  providerIdentity: { findUnique: async () => ({ user_id: user.id }) },
};
const database = {
  googleFlow: { findFirst: async () => ({ id: 'flow' }) },
  providerIdentity: { findUnique: async () => ({ user: { email: user.email } }) },
  $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx),
};
mock.module('../src/auth/repository.js', { namedExports: { activeGoogleFlow: () => ({}), createGoogleFlow: async () => ({}), createProfile: async () => {}, db: () => database, lockedUser: async () => user } });
mock.module('../src/auth/service.js', { namedExports: { AuthError: TestAuthError, issueSession: async () => { issued++; return { token: 'token' }; } } });
mock.module('../src/config/env.js', { namedExports: { env: { GOOGLE_CLIENT_ID: 'client' } } });
mock.module('../src/auth/security.js', { namedExports: { csrfFor: () => 'nonce', digest: () => 'digest', newRefresh: () => 'cookie' } });
mock.module('../src/auth/google-verifier.js', { namedExports: { verifyGoogle: async () => ({ subject: 'subject', email: 'person@gmail.com', display_name: null, authoritative_email: true }) } });
mock.module('../src/auth/email-policy.js', { namedExports: { isDisposableEmail: () => false, validateEmailDomain: async () => {} } });
mock.module('../src/auth/schemas.js', { namedExports: { registerSchema: z.object({ email: z.string(), password: z.string() }) } });
const { exchangeGoogle } = await import('../src/auth/google-service.js');

test('Google cannot bypass an unassessed password and Google-only accounts remain usable', async () => {
  const binding = { id: 'flow', browser_digest: 'browser' };
  await assert.rejects(exchangeGoogle(binding, 'credential'), /reset your password/i);
  assert.equal(issued, 0);
  user.password_policy_version = 1;
  await exchangeGoogle(binding, 'credential');
  assert.equal(issued, 1);
  user.password_hash = null; user.password_policy_version = 0;
  await exchangeGoogle(binding, 'credential');
  assert.equal(issued, 2);
});
