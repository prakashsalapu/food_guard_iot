import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '../src/generated/prisma/client.js';
import { fulfilRequirement, fulfilRequirementInTransaction } from '../src/allocation/requirements.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { env } from '../src/config/env.js';
import { AuthError } from '../src/auth/service.js';
import type { Principal } from '../src/auth/middleware.js';
import type { Tx } from '../src/donations/repository.js';
import type { DonationInput } from '../src/donations/schemas.js';

const donor: Principal = { id: 'donor', sessionId: 'session', role: 'DONOR', approval: 'APPROVED', verified: true };
const input = (): DonationInput => ({ category: 'BAKERY', quantity: '5', unit: 'SERVING', description: 'Bread', preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(), pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Pickup' });
function fixture(options: { eligible?: boolean; available?: boolean; near?: boolean; failSnapshot?: boolean; finalExpired?: boolean; donationExpired?: boolean } = {}) {
  const calls: string[] = [];
  const recipients: Array<{ owner_id: string; kind: string }> = [];
  const tx = {
    $queryRaw: async (query: Prisma.Sql | TemplateStringsArray) => {
      const sql = Array.from('strings' in query ? query.strings : query).join('?');
      calls.push(sql);
      if (sql.includes('SELECT u.role, u.approval')) return options.eligible === false ? [] : [{ role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), user_id: 'donor', expires_at: new Date(Date.now() + 3600000) }];
      if (sql.includes('FROM food_requirements r JOIN profiles')) return options.available === false ? [] : [{ orphanage_id: 'recipient', category: 'BAKERY', unit: 'SERVING', quantity: '5', near: options.near !== false }];
      if (sql.includes('WITH published')) return [{ id: 'donation' }];
      if (sql.includes('pg_advisory_xact_lock')) return [{}];
      throw new Error('Unexpected query');
    },
    $executeRaw: async (query: Prisma.Sql | TemplateStringsArray) => {
      const sql = Array.from('strings' in query ? query.strings : query).join('?'); calls.push(sql);
      if (sql.includes('destination_point=r.location')) return options.failSnapshot ? 0 : 1;
      if (sql.includes("UPDATE donations SET status='RESERVED'")) return options.donationExpired ? 0 : 1;
      if (sql.includes("status='ACCEPTED'")) return options.finalExpired ? 0 : 1;
      return 1;
    },
    foodRequest: { create: async () => { calls.push('reservation'); return { id: 'reservation' }; } },
    delivery: { create: async () => { calls.push('delivery'); return { id: 'delivery' }; } },
    donation: { update: async () => { calls.push('reserved'); } },
    auditLog: { create: async () => ({ id: 'event' }), createMany: async () => ({ count: 2 }) },
    notification: { createMany: async ({ data }: { data: typeof recipients }) => { recipients.push(...data); return { count: data.length }; } }, outbox: { create: async () => ({}) },
  } as unknown as Tx;
  return { tx, calls, recipients };
}
test('fulfilment creates linked records, snapshots destination and dispatches volunteers', async () => {
  const { tx, calls, recipients } = fixture();
  const result = await fulfilRequirementInTransaction(tx, donor, 'requirement', input(), 'trace');
  assert.deepEqual(result, { donationId: 'donation', reservationId: 'reservation', deliveryId: 'delivery' });
  assert.ok(calls.some(sql => sql.includes('FOR UPDATE OF r') && sql.includes('required_by>clock_timestamp()')));
  assert.ok(calls.some(sql => sql.includes('destination_point=r.location') && sql.includes('destination_address=r.address')));
  assert.ok(calls.some(sql => sql.includes('DELIVERY_AVAILABLE') && sql.includes('ST_DWithin')));
  assert.deepEqual(recipients.map(({ owner_id, kind }) => ({ owner_id, kind })), [
    { owner_id: 'recipient', kind: 'FOOD_REQUIREMENT_ACCEPTED' },
    { owner_id: 'donor', kind: 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU' },
  ]);
  assert.ok(calls.some(sql => sql.includes('FOOD_REQUIREMENT_UNAVAILABLE') && sql.includes('FOOD_REQUIREMENT_URGENT') && sql.includes('n.owner_id<>') && sql.includes("u.role='DONOR'") && sql.includes('ST_DWithin') && sql.includes('ON CONFLICT')));
});
test('a repeated fulfilment key returns the same result and rejects changed input', { skip: !env.DATABASE_URL }, async () => {
  const db = getPrisma(); const original = db.$transaction;
  const { tx, calls } = fixture();
  let saved: { request_digest: string; result_body: unknown; expires_at: Date } | undefined;
  Object.assign(tx, { idempotencyKey: { findUnique: async () => saved ?? null, upsert: async ({ create }: { create: typeof saved }) => { saved = create; return create; } } });
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
  try {
    const payload = input();
    const first = await fulfilRequirement(donor, 'requirement', payload, 'trace', 'same-key');
    assert.deepEqual(await fulfilRequirement(donor, 'requirement', payload, 'trace', 'same-key'), first);
    await assert.rejects(fulfilRequirement(donor, 'requirement', { ...payload, description: 'Changed' }, 'trace', 'same-key'), (error: unknown) => error instanceof AuthError && error.code === 'IDEMPOTENCY_CONFLICT');
    assert.equal(calls.filter(call => call.includes('WITH published')).length, 1);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});
test('unavailable, expired or already accepted requirements cannot create records', async () => {
  const { tx, calls } = fixture({ available: false });
  await assert.rejects(fulfilRequirementInTransaction(tx, donor, 'requirement', input(), 'trace'), (error: unknown) => error instanceof AuthError && error.status === 409);
  assert.equal(calls.includes('reservation'), false);
});
test('ineligible and distant donors cannot fulfil', async () => {
  for (const options of [{ eligible: false }, { near: false }]) {
    const { tx, calls } = fixture(options);
    await assert.rejects(fulfilRequirementInTransaction(tx, donor, 'requirement', input(), 'trace'), AuthError);
    assert.equal(calls.includes('reservation'), false);
  }
});
test('mismatched quantities cannot create a reservation', async () => {
  const { tx, calls } = fixture();
  await assert.rejects(fulfilRequirementInTransaction(tx, donor, 'requirement', { ...input(), quantity: '6' }, 'trace'), (error: unknown) => error instanceof AuthError && error.status === 400);
  assert.equal(calls.includes('reservation'), false);
});
test('snapshot failure and expiry at final write abort the transaction callback', async () => {
  for (const options of [{ failSnapshot: true }, { finalExpired: true }, { donationExpired: true }]) {
    const { tx } = fixture(options);
    await assert.rejects(fulfilRequirementInTransaction(tx, donor, 'requirement', input(), 'trace'), (error: unknown) => error instanceof AuthError && error.status === 409);
  }
});
