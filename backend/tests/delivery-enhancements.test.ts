import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { detail, preciseAddresses, deliveryDestinationProjection } from '../src/deliveries/service.js';
import { reserve } from '../src/allocation/service.js';
import { discover } from '../src/allocation/repository.js';
import { discoverySchema } from '../src/allocation/schemas.js';
import { notificationRouter } from '../src/notifications/routes.js';
import { signAccess } from '../src/auth/security.js';
import { AuthError } from '../src/auth/service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import type { Tx } from '../src/donations/repository.js';
import type { Principal } from '../src/auth/middleware.js';
import { env } from '../src/config/env.js';
import { monitoring, monitoringOnlyHold } from '../src/deliveries/monitoring.js';
import { manualResume } from '../src/deliveries/schemas.js';

// Exercise the real service and authenticated routes with isolated repository doubles.
// No database queries, Firebase calls, account changes or migrations are performed.
test('delivery destination query prefers the stored snapshot and retains the profile fallback', async () => {
  let sql = '';
  let values: unknown[] = [];
  const tx = { $queryRaw: async (query: Prisma.Sql) => {
    sql = query.strings.join('?'); values = query.values;
    return [];
  } } as unknown as Tx;
  await preciseAddresses(tx, 'delivery-id', 'donation-id', 'recipient-id');
  assert.match(sql, /COALESCE\(to_jsonb\(j\)->>'destination_address',\s*o\.address\)/);
  assert.match(sql, /ST_Y\(COALESCE\(\(to_jsonb\(j\)->>'destination_point'\)::geography,\s*o\.service_point\)::geometry\)/);
  assert.match(sql, /ST_X\(COALESCE\(\(to_jsonb\(j\)->>'destination_point'\)::geography,\s*o\.service_point\)::geometry\)/);
  assert.match(sql, /j\.donation_id=d\.id/);
  assert.deepEqual(values, ['delivery-id', 'recipient-id', 'donation-id']);
});

test('PostGIS destination projection uses the requirement snapshot or the regular profile location', { skip: !env.DATABASE_URL || process.env.FG_UNIT_TEST === '1' }, async () => {
  const db = getPrisma();
  try {
    const rows = await db.$queryRaw<Array<{ dropoffAddress: string; dropoffLat: number; dropoffLng: number }>>(Prisma.sql`
      WITH j(destination_address,destination_point) AS (VALUES
        ('Requested address'::text,ST_SetSRID(ST_MakePoint(83,17),4326)::geography),
        (NULL::text,NULL::geography)),
      o(address,service_point) AS (VALUES ('Profile address'::text,ST_SetSRID(ST_MakePoint(77,12),4326)::geography))
      SELECT ${deliveryDestinationProjection} FROM j CROSS JOIN o ORDER BY j.destination_address NULLS LAST`);
    assert.deepEqual(rows, [
      { dropoffAddress: 'Requested address', dropoffLat: 17, dropoffLng: 83 },
      { dropoffAddress: 'Profile address', dropoffLat: 12, dropoffLng: 77 },
    ]);
    const legacy = await db.$queryRaw<typeof rows>(Prisma.sql`
      WITH j(id) AS (VALUES (1)),
      o(address,service_point) AS (VALUES ('Profile address'::text,ST_SetSRID(ST_MakePoint(77,12),4326)::geography))
      SELECT ${deliveryDestinationProjection} FROM j CROSS JOIN o`);
    assert.deepEqual(legacy, [{ dropoffAddress: 'Profile address', dropoffLat: 12, dropoffLng: 77 }]);
  } finally { await disconnectDatabase(); }
});

test('delivery contact authorization, consent, terminal privacy and recorded timelines', async () => {
  if (!env.DATABASE_URL) return;
  const db = getPrisma(); const original = db.$transaction;
  const principal: Principal = { id: 'donor', sessionId: 'session', role: 'DONOR', approval: 'APPROVED', verified: true };
  let status = 'ASSIGNED', consenting = true, owner = 'donor';
  const custodyLocks: string[] = [];
  const date = new Date('2026-12-16T10:00:00Z');
  const job = () => ({ id: 'delivery', status, version: 1, orphanage_id: 'recipient', volunteer_id: 'volunteer', donation_id: 'food', request_id: 'request', pickup_at: null,
    donation: { donor_id: owner, category: 'COOKED', quantity: new Prisma.Decimal(1), unit: 'KG', use_by: new Date(Date.now() + 3600000) }, request: { created_at: date, status: 'ACCEPTED' } });
  const tx = {
    $queryRaw: async (query: TemplateStringsArray | { strings: readonly string[] }) => {
      const sql = Array.from('strings' in query ? query.strings : query).join('?');
      if (sql.includes('FOR UPDATE')) custodyLocks.push(sql);
      if (sql.includes('SELECT u.role, u.approval')) return [{ role: 'DONOR', approval: 'APPROVED', verified_at: date, user_id: 'donor', expires_at: new Date(Date.now() + 3600000) }];
      if (sql.includes('SELECT d.pickup_address')) return [{ pickupLat: 0, pickupLng: 0, recipientContact: consenting ? '+919000000001' : null, donorContact: null }];
      if (sql.includes('AS cause')) return [{ cause: null, critical: false, warning: false, quality: null, capturedAt: null }];
      return [{ id: 'food' }];
    },
    delivery: { findUnique: async () => job(), findUniqueOrThrow: async () => job() },
    deviceAssignment: { findFirst: async () => null },
    profile: { findUnique: async () => ({ display_name: 'Volunteer', adult_contact: '+919000000002', contact_consent: consenting }) },
    auditLog: { findMany: async (args: { where: { entity_type?: string } }) => args.where.entity_type === 'DONATION' ? [{ id: 'published', to_state: 'AVAILABLE', timestamp: date }] : [{ id: 'assigned', from_state: 'AWAITING_CLAIM', to_state: 'ASSIGNED', timestamp: date }, { id: 'gps', from_state: 'ASSIGNED', to_state: 'ASSIGNED', timestamp: date }] },
  } as unknown as Tx;
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
  try {
    const active = await detail(principal, 'delivery', 'trace') as Record<string, unknown>;
    assert.equal(custodyLocks.length, 0, 'Ordinary dashboard reads must not acquire the custody write lock');
    assert.equal(active.recipientContact, '+919000000001'); assert.equal(active.volunteerContact, '+919000000002');
    assert.deepEqual((active.timeline as Array<{ to_state: string }>).map(e => e.to_state), ['AVAILABLE', 'RESERVED', 'ASSIGNED']);
    consenting = false;
    const privateResult = await detail(principal, 'delivery', 'trace') as Record<string, unknown>;
    assert.equal(privateResult.recipientContact, null); assert.equal(privateResult.volunteerContact, null);
    status = 'CANCELLED';
    const cancelled = await detail(principal, 'delivery', 'trace') as Record<string, unknown>;
    assert.equal(cancelled.recipientContact, undefined); assert.equal(cancelled.volunteerContact, null);
    owner = 'other';
    await assert.rejects(detail(principal, 'delivery', 'trace'), (error: unknown) => error instanceof AuthError && error.status === 403);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});

test('reservation final write rejects expiry reached after reservation work', async () => {
  if (!env.DATABASE_URL) return;
  const db = getPrisma(); const original = db.$transaction;
  let finalGuard = false;
  const tx = {
    $queryRaw: async (query: TemplateStringsArray) => {
      const sql = query.join('?');
      if (sql.includes('SELECT u.role, u.approval')) return [{ role: 'ORPHANAGE', approval: 'APPROVED', user_id: 'recipient', expires_at: new Date(Date.now() + 3600000) }];
      if (sql.includes('SELECT donor_id')) return [{ donor_id: 'donor', quantity: '1', unit: 'KG' }];
      if (sql.includes('ST_DWithin')) return [{ near: true }];
      return [{ id: 'donor' }];
    },
    $executeRaw: async (query: TemplateStringsArray) => { const sql = query.join('?'); if (sql.includes("UPDATE donations SET status='RESERVED'")) { finalGuard = sql.includes('use_by>clock_timestamp()'); return 0; } return 1; },
    idempotencyKey: { findUnique: async () => null, upsert: async () => ({}) },
    outbox: { create: async () => ({}) },
    foodRequest: { create: async () => ({ id: 'request' }) }, delivery: { create: async () => ({ id: 'delivery' }) },
    auditLog: { create: async () => ({ id: 'event' }), createMany: async () => ({}) }, notification: { createMany: async () => ({}) },
  } as unknown as Tx;
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
  try {
    await assert.rejects(reserve({ id: 'recipient', sessionId: 'session', role: 'ORPHANAGE', approval: 'APPROVED', verified: false }, 'food', 'key', {}, 'trace'), (error: unknown) => error instanceof AuthError && error.code === 'EXPIRED');
    assert.equal(finalGuard, true);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});

test('urgent discovery uses expiry-first ordering and a matching pagination cursor', async () => {
  const useBy = new Date('2026-12-16T12:00:00Z');
  const tx = { $queryRaw: async (query: { text: string }) => {
    assert.ok(query.text.includes('ORDER BY "useBy","distanceM",id'));
    return [{ id: randomUUID(), useBy, expiryCursor: '2026-12-16T12:00:00.000123Z', distanceM: 100 }, { id: randomUUID(), useBy, expiryCursor: '2026-12-16T12:00:00.000123Z', distanceM: 200 }];
  } } as unknown as Tx;
  const result = await discover(tx, 'recipient', discoverySchema.parse({ limit: 1 }));
  const cursor = JSON.parse(Buffer.from(result.nextCursor!, 'base64url').toString());
  assert.equal(cursor.useBy, '2026-12-16T12:00:00.000123Z'); assert.equal(cursor.distanceM, 100);
  assert.ok(!('expiryCursor' in result.data[0]));
});

test('device registration requires authentication, supports multiple devices and deletes only the owner token', async () => {
  if (!env.DATABASE_URL) return;
  const db = getPrisma(); const previousEnabled = env.FCM_ENABLED; env.FCM_ENABLED = true;
  const originalSession = db.session.findUnique, originalUpsert = db.pushToken.upsert, originalDelete = db.pushToken.deleteMany;
  const owner = randomUUID(), session = randomUUID();
  const registrations: unknown[] = []; const deletions: unknown[] = [];
  db.session.findUnique = (async () => ({ id: session, user_id: owner, family_id: randomUUID(), last_seen_at: new Date(), expires_at: new Date(Date.now() + 3600000), user: { id: owner, email: 'test@example.com', role: 'VOLUNTEER', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } })) as unknown as typeof originalSession;
  db.pushToken.upsert = (async (args: unknown) => { registrations.push(args); return {}; }) as unknown as typeof originalUpsert;
  db.pushToken.deleteMany = (async (args: unknown) => { deletions.push(args); return { count: 1 }; }) as unknown as typeof originalDelete;
  const server = express().use(express.json()).use(notificationRouter).listen(0, '127.0.0.1');
  await once(server, 'listening'); const address = server.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/notifications/devices`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${signAccess(owner, session)}` };
  try {
    const unauthenticated = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'synthetic-device-token-1' }) });
    assert.equal(unauthenticated.status, 401);
    for (const token of ['synthetic-device-token-1', 'synthetic-device-token-2']) assert.equal((await fetch(url, { method: 'POST', headers, body: JSON.stringify({ token }) })).status, 204);
    assert.equal(registrations.length, 2);
    assert.equal((await fetch(url, { method: 'DELETE', headers, body: JSON.stringify({ token: 'synthetic-device-token-1' }) })).status, 204);
    assert.equal((deletions[0] as { where: { owner_id: string } }).where.owner_id, owner);
  } finally {
    db.session.findUnique = originalSession; db.pushToken.upsert = originalUpsert; db.pushToken.deleteMany = originalDelete; env.FCM_ENABLED = previousEnabled;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});


test('monitoring availability never blocks while other critical alerts remain blocking', async () => {
  let sql = '';
  const tx = { $queryRaw: async (query: Prisma.Sql) => {
    sql = query.strings.join('?');
    return [{ cause: null, critical: false, warning: false, quality: null, capturedAt: null, paired: false }];
  } } as unknown as Tx;
  await monitoring(tx, 'delivery');
  assert.match(sql, /WHEN d\.use_by<=clock_timestamp\(\) THEN 'EXPIRED'/);
  assert.match(sql, /AS availability/);
  assert.match(sql, /\(a\.id IS NOT NULL\) AS paired/);
  assert.match(sql, /severity='CRITICAL' AND status<>'RESOLVED'/);
  assert.match(sql, /cause NOT IN \('MONITORING_UNAVAILABLE','MONITORING_STALE','MONITORING_DEGRADED','MONITORING_UNREVIEWED'\)/);
});


test('manual recovery accepts only monitoring-origin holds with an explicit inspection', () => {
  assert.equal(monitoringOnlyHold('MONITORING_UNAVAILABLE'), true);
  assert.equal(monitoringOnlyHold('MONITORING_STALE'), true);
  for (const reason of ['EXPIRED', 'SPOILAGE', 'Unresolved critical review.', 'Volunteer concern', null]) assert.equal(monitoringOnlyHold(reason), false);
  assert.equal(manualResume.safeParse({ manualSafetyConfirmed: true, inspection: 'Checked food and packaging' }).success, true);
  assert.equal(manualResume.safeParse({ manualSafetyConfirmed: false, inspection: 'Checked' }).success, false);
  assert.equal(manualResume.safeParse({ manualSafetyConfirmed: true, inspection: '  ' }).success, false);
});
