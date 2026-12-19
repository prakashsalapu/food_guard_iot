import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';

type Challenge = { email: string; browser_digest: string; code_digest: string | null; expires_at: Date; sent_at: Date; window_start: Date; send_count: number; attempts: number; verified_at: Date | null; password_hash: string | null };
const rows = new Map<string, Challenge>();
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'person@example.com', role: 'DONOR', password_hash: 'old', approval: 'APPROVED' };
let delivered = '';
let revoked = false;
let tokensRevoked = false;
const challenges = {
  deleteMany: async () => ({}),
  findUnique: async ({ where }: { where: { email: string } }) => rows.get(where.email) ?? null,
  findFirst: async ({ where }: { where: { browser_digest: string } }) => [...rows.values()].find(row => row.browser_digest === where.browser_digest) ?? null,
  upsert: async ({ where, create, update }: { where: { email: string }; create: Challenge; update: Partial<Challenge> }) => {
    const row = rows.get(where.email);
    rows.set(where.email, row ? { ...row, ...update } : create);
  },
  update: async ({ where, data }: { where: { email: string }; data: Omit<Partial<Challenge>, 'attempts'> & { attempts?: number | { increment: number } } }) => {
    const row = rows.get(where.email)!;
    const { attempts, ...rest } = data;
    Object.assign(row, rest);
    if (attempts !== undefined) row.attempts = typeof attempts === 'number' ? attempts : row.attempts + attempts.increment;
  },
  updateMany: async () => ({}),
  delete: async ({ where }: { where: { email: string } }) => { rows.delete(where.email); },
};
const tx = {
  signupVerification: challenges,
  user: {
    findFirst: async ({ where }: { where: { id?: string; email?: { equals: string }; role?: { in: string[] } } }) =>
      (!where.id || where.id === user.id) && where.email?.equals === user.email && where.role?.in.includes(user.role) ? user : null,
    update: async ({ data }: { data: { password_hash: string } }) => { user.password_hash = data.password_hash; },
  },
  session: { updateMany: async () => { revoked = true; } },
  authToken: { updateMany: async () => { tokensRevoked = true; } },
  $queryRaw: async () => [],
};
const database = { ...tx, $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) };
mock.module('../src/auth/repository.js', { namedExports: { db: () => database, lockedUser: async (_tx: unknown, id: string) => id === user.id ? user : null } });
mock.module('../src/config/env.js', { namedExports: { env: { JWT_SECRET: 'a-test-secret-with-at-least-32-characters', GMAIL_SENDER: 'foodguard.iot@gmail.com', GMAIL_CLIENT_ID: 'id', GMAIL_CLIENT_SECRET: 'secret', GMAIL_REFRESH_TOKEN: 'refresh' } } });
mock.module('../src/auth/signup-verification.js', { namedExports: { deliver: async (_email: string, code: string) => { delivered = code; } } });
mock.module('../src/auth/service.js', { namedExports: { AuthError: class AuthError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } } } });
mock.module('../src/auth/password-policy.js', { namedExports: { validatePassword: async () => {} } });
const recovery = await import('../src/auth/password-reset.js');

test('reset code expires, limits attempts and yields a single-use authorization', async () => {
  const cookie = await recovery.sendResetCode(user.email);
  assert.match(delivered, /^\d{6}$/);
  await assert.rejects(recovery.sendResetCode(user.email), /wait one minute/i);
  const wrong = delivered === '000000' ? '000001' : '000000';
  await assert.rejects(recovery.verifyResetCode(cookie, wrong), /invalid or expired/i);
  const proof = await recovery.verifyResetCode(cookie, delivered);
  await assert.rejects(recovery.verifyResetCode(cookie, delivered), /invalid or expired/i);
  await recovery.resetPassword(proof, 'new-password');
  assert.equal(await bcrypt.compare('new-password', user.password_hash), true);
  assert.equal(revoked, true);
  assert.equal(tokensRevoked, true);
  await assert.rejects(recovery.resetPassword(proof, 'other-password'), /expired/i);
  rows.clear();
  const expiredCookie = await recovery.sendResetCode(user.email);
  rows.get(`password-reset:${user.email}`)!.expires_at = new Date(0);
  await assert.rejects(recovery.verifyResetCode(expiredCookie, delivered), /invalid or expired/i);
  rows.clear();
  const attemptsCookie = await recovery.sendResetCode(user.email);
  const incorrect = delivered === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(recovery.verifyResetCode(attemptsCookie, incorrect));
  await assert.rejects(recovery.verifyResetCode(attemptsCookie, delivered), /invalid or expired/i);
});

test('unknown and admin accounts cannot obtain reset authorization', async () => {
  rows.clear(); delivered = '';
  const absent = await recovery.sendResetCode('absent@example.com');
  assert.equal(delivered, '');
  await assert.rejects(recovery.verifyResetCode(absent, '123456'));
  rows.clear(); user.role = 'ADMIN';
  const admin = await recovery.sendResetCode(user.email);
  assert.equal(delivered, '');
  await assert.rejects(recovery.verifyResetCode(admin, '123456'));
});
