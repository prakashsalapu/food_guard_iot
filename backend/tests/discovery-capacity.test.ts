import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discover } from '../src/allocation/repository.js';
import { discoverySchema } from '../src/allocation/schemas.js';
import type { Tx } from '../src/donations/repository.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { reserve } from '../src/allocation/service.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { env } from '../src/config/env.js';

test('discovery uses location and availability without a capacity record', async () => {
  let statement: Prisma.Sql | undefined;
  const tx = { $queryRaw: async (sql: Prisma.Sql) => { statement = sql; return []; } } as unknown as Tx;
  const page = await discover(tx, '00000000-0000-4000-8000-000000000001', discoverySchema.parse({ radiusM: '5000', unit: 'KG', minQuantity: '2' }));
  assert.deepEqual(page, { data: [], nextCursor: null });
  assert.ok(statement);
  assert.doesNotMatch(statement.text, /capacities|c\.maximum|c\.reserved/i);
  assert.match(statement.text, /ST_DWithin/);
  assert.match(statement.text, /d\.status='AVAILABLE'/);
  assert.match(statement.text, /d\.quantity>=/);
  assert.ok(statement.values.includes(5000));
});


test('a nearby orphanage can reserve a full donation without a capacity record', { skip: !env.DATABASE_URL ? 'Test requires a non-production DATABASE_URL; transactions are mocked.' : false }, async () => {
  const db = getPrisma();
  const original = db.$transaction;
  const writes: string[] = [];
  let requestData: unknown;
  const tx = {
    $queryRaw: async (query: TemplateStringsArray) => {
      const sql = query.join('?');
      assert.doesNotMatch(sql, /\bcapacities\b/i);
      if (sql.includes('SELECT u.role, u.approval')) return [{ role: 'ORPHANAGE', approval: 'APPROVED', verified_at: new Date(), user_id: 'recipient', expires_at: new Date(Date.now() + 60_000) }];
      if (sql.includes('SELECT donor_id')) return [{ donor_id: 'donor', quantity: '5.500', unit: 'KG' }];
      if (sql.includes('ST_DWithin')) return [{ near: true }];
      if (sql.includes('SELECT id FROM users')) return [{ id: 'donor' }];
      throw new Error('Unexpected reservation read.');
    },
    $executeRaw: async (query: TemplateStringsArray) => {
      const sql = query.join('?');
      assert.doesNotMatch(sql, /\bcapacities\b/i);
      writes.push(sql);
      return 1;
    },
    idempotencyKey: { findUnique: async () => null, upsert: async () => ({}) },
    foodRequest: { create: async ({ data }: { data: unknown }) => { requestData = data; return { id: 'request' }; } },
    delivery: { create: async () => ({ id: 'delivery' }) },
    auditLog: { create: async () => ({ id: 'event' }), createMany: async () => ({}) },
    outbox: { create: async () => ({}) },
    notification: { createMany: async () => ({}) },
  } as unknown as Tx;
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
  try {
    const result = await reserve({ id: 'recipient', sessionId: 'session', role: 'ORPHANAGE', approval: 'APPROVED', verified: true }, 'food', 'key', {}, 'trace');
    assert.deepEqual(result, { requestId: 'request', deliveryId: 'delivery', status: 'ACCEPTED' });
    assert.deepEqual(requestData, { donation_id: 'food', orphanage_id: 'recipient' });
    assert.ok(writes.some(sql => sql.includes("UPDATE donations SET status='RESERVED'")));
  } finally {
    db.$transaction = original;
    await disconnectDatabase();
  }
});
