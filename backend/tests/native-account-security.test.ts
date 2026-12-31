import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';

const { app } = await import('../src/app.js');
const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const { env } = await import('../src/config/env.js');
const { signAccess } = await import('../src/auth/security.js');

test('native policy and account verification retain authorization, browser and OTP protections', async () => {
  assert.equal(env.NODE_ENV, 'test');
  assert.equal(env.TEMPORARY_RELAX_EMAIL_POLICY, false);
  assert.equal(new URL(env.DATABASE_URL!).port, '1');
  const client = getPrisma();
  const oldLookup = client.session.findUnique, oldUserUpdate = client.user.updateMany, oldTransaction = client.$transaction;
  const account = { id: 'account-one', email: 'person@example.org', role: 'DONOR', approval: 'APPROVED', verified_at: null as Date | null, policy_accepted_at: null as Date | null };
  const session = { user_id: account.id, family_id: 'family-one', revoked_at: null, revoked_reason: null, consumed_at: null, expires_at: new Date(Date.now() + 60_000), last_seen_at: new Date(), user: account };
  const validCode = '123456';
  const digest = createHmac('sha256', env.JWT_SECRET!).update(`signup:account:${account.id}:${account.email}:${validCode}`).digest('hex');
  let row: { code_digest: string; expires_at: Date; attempts: number } | null = { code_digest: digest, expires_at: new Date(Date.now() + 60_000), attempts: 0 };
  let policyUpdates = 0, verifiedUpdates = 0;
  client.session.findUnique = (async ({ where }: { where: { id: string } }) => where.id === 'session-one' ? session : null) as unknown as typeof oldLookup;
  client.user.updateMany = (async (args: { where: { id: string }; data: { policy_accepted_at: Date; privacy_version: string; terms_version: string } }) => {
    assert.equal(args.where.id, account.id); assert.equal(args.data.privacy_version, '2026-12-16'); assert.equal(args.data.terms_version, '2026-12-16');
    if (!account.policy_accepted_at) { account.policy_accepted_at = args.data.policy_accepted_at; policyUpdates++; return { count: 1 }; }
    return { count: 0 };
  }) as unknown as typeof oldUserUpdate;
  const tx = {
    $queryRaw: async () => [],
    user: { findUnique: async ({ where }: { where: { id: string } }) => where.id === account.id ? account : null,
      updateMany: async ({ where }: { where: { id: string; email: string } }) => { assert.equal(where.id, account.id); assert.equal(where.email, account.email); account.verified_at = new Date(); verifiedUpdates++; return { count: 1 }; } },
    signupVerification: { findUnique: async () => row, update: async () => { if (row) row.attempts++; }, delete: async () => { row = null; } },
  };
  client.$transaction = (async (callback: (value: unknown) => Promise<unknown>) => callback(tx)) as unknown as typeof oldTransaction;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const root = `http://127.0.0.1:${address.port}/api/v1`;
    const token = signAccess(account.id, 'session-one');
    const post = (path: string, body: object, bearer?: string, extra: Record<string, string> = {}) => fetch(root + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...extra }, body: JSON.stringify(body) });
    const policy = '/auth/native/account/policy-acceptance', verify = '/auth/native/account/email-verification/verify';
    assert.equal((await post(policy, { policyAccepted: true })).status, 401);
    assert.equal((await post(policy, { policyAccepted: true }, 'invalid')).status, 401);
    const expired = jwt.sign({}, env.JWT_SECRET!, { algorithm: 'HS256', subject: account.id, jwtid: 'session-one', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, expiresIn: -1 });
    assert.equal((await post(policy, { policyAccepted: true }, expired)).status, 401);
    assert.equal((await post(policy, { policyAccepted: true }, signAccess(account.id, 'another-session'))).status, 401);
    assert.equal((await post(policy, { policyAccepted: true }, signAccess('another-account', 'session-one'))).status, 401);
    const browserHeaders: Record<string, string>[] = [{ Origin: 'http://localhost:5173' }, { Cookie: 'fg_refresh=example' }, { 'Sec-Fetch-Site': 'same-origin' }];
    for (const headers of browserHeaders) assert.equal((await post(policy, { policyAccepted: true }, token, headers)).status, 403);
    assert.equal((await post(verify, { code: validCode }, token)).status, 403);
    assert.equal((await post(policy, { policyAccepted: false }, token)).status, 400);
    assert.equal((await post(policy, { policyAccepted: true, userId: 'another-account' }, token)).status, 400);
    assert.equal((await post(policy, { policyAccepted: true }, token)).status, 204);
    assert.equal(policyUpdates, 1); assert.ok(account.policy_accepted_at);
    assert.equal((await post('/me/policy-acceptance', { policyAccepted: true }, token)).status, 403);
    assert.equal((await post('/me/policy-acceptance', { policyAccepted: true }, token, { Origin: 'https://untrusted.example' })).status, 403);
    assert.equal((await post('/me/policy-acceptance', { policyAccepted: true }, token, { Origin: env.FRONTEND_ORIGIN })).status, 204);
    assert.equal(policyUpdates, 1);
    assert.equal((await post(verify, { code: validCode, userId: 'another-account' }, token)).status, 400);
    row = { code_digest: digest, expires_at: new Date(Date.now() - 1000), attempts: 0 };
    assert.equal((await post(verify, { code: validCode }, token)).status, 400); assert.equal(verifiedUpdates, 0);
    row = { code_digest: digest, expires_at: new Date(Date.now() + 60_000), attempts: 4 };
    assert.equal((await post(verify, { code: '000000' }, token)).status, 400); assert.equal(row.attempts, 5);
    assert.equal((await post(verify, { code: validCode }, token)).status, 400); assert.equal(verifiedUpdates, 0);
    row = { code_digest: digest, expires_at: new Date(Date.now() + 60_000), attempts: 0 };
    assert.equal((await post(verify, { code: validCode }, token)).status, 200); assert.equal(verifiedUpdates, 1); assert.equal(row, null);
    let limited = false;
    for (let i = 0; i < 35; i++) if ((await post(verify, { code: 'bad' }, token)).status === 429) { limited = true; break; }
    assert.equal(limited, true);
  } finally {
    client.session.findUnique = oldLookup; client.user.updateMany = oldUserUpdate; client.$transaction = oldTransaction;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});
