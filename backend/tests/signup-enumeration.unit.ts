import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

let known = true;
let requests = 0;
const tx = {
  $queryRaw: async () => [],
  user: { findFirst: async () => known ? { id: 'user' } : null },
  signupVerification: { findUnique: async () => null, upsert: async () => ({}) },
};
const database = { signupVerification: { deleteMany: async () => ({}), updateMany: async () => ({}) }, $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) };
mock.module('../src/auth/repository.js', { namedExports: { db: () => database } });
mock.module('../src/config/env.js', { namedExports: { env: { JWT_SECRET: 'test-secret-with-at-least-32-characters', GMAIL_SENDER: 'foodguard.iot@gmail.com', GMAIL_CLIENT_ID: 'id', GMAIL_CLIENT_SECRET: 'secret', GMAIL_REFRESH_TOKEN: 'refresh' } } });
mock.module('../src/auth/service.js', { namedExports: { AuthError: class AuthError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } } } });
mock.module('../src/auth/password-policy.js', { namedExports: { validatePassword: async () => {} } });
globalThis.fetch = async input => { requests++; return String(input).includes('oauth2.googleapis.com') ? Response.json({ access_token: 'test-token' }) : Response.json({}); };
const { sendCode } = await import('../src/auth/signup-verification.js');

test('signup requests return the same response for known and unknown accounts', async () => {
  const existing = await sendCode('existing@example.com');
  assert.equal(requests, 0);
  known = false;
  const unknown = await sendCode('new@example.com');
  assert.match(existing, /^[A-Za-z0-9_-]{43}$/);
  assert.match(unknown, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(existing, unknown);
  assert.ok(requests > 0);
});
