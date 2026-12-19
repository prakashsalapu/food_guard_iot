import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
const rows = new Map<string, { attempts: number; window_start: Date }>();
const tx = { $queryRaw: async () => [], signupVerification: {
  findUnique: async ({ where }: { where: { email: string } }) => rows.get(where.email) ?? null,
  upsert: async ({ where, create, update }: { where: { email: string }; create: { attempts: number; window_start: Date }; update: { attempts: number; window_start: Date } }) => { rows.set(where.email, rows.has(where.email) ? update : create); },
} };
mock.module('../src/auth/repository.js', { namedExports: { db: () => ({ $transaction: async (fn: (value: typeof tx) => unknown) => fn(tx) }) } });
mock.module('../src/auth/service.js', { namedExports: { AuthError: class AuthError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } } } });
const { consumeLoginBudget } = await import('../src/auth/login-rate-limit.js');
test('limits repeated attempts per account while keeping separate accounts independent', async () => {
  for (let i = 0; i < 10; i++) await consumeLoginBudget('person@example.com');
  await assert.rejects(consumeLoginBudget('person@example.com'), /too many/i);
  await consumeLoginBudget('different@example.com');
});
