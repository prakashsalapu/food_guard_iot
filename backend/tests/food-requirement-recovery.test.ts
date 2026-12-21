import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '../src/generated/prisma/client.js';
import { expirePendingRequirements, recoverRequirement } from '../src/allocation/requirement-status.js';
import type { Tx } from '../src/donations/repository.js';
import { cancelPendingRequirement } from '../src/allocation/requirements.js';
import type { Principal } from '../src/auth/middleware.js';
import { AuthError } from '../src/auth/service.js';
import { env } from '../src/config/env.js';

test('only the owner can cancel a current pending requirement once', async () => {
  let pending = true; let audits = 0;
  const tx = {
    $queryRaw: async (query: TemplateStringsArray, ...values: unknown[]) => {
      const sql = query.join('?');
      if (sql.includes('SELECT u.role')) return [{ role: 'ORPHANAGE', approval: 'APPROVED', verified_at: new Date(), user_id: 'owner', expires_at: new Date(Date.now() + 3600000) }];
      assert.match(sql, /orphanage_id=/); assert.match(sql, /status='PENDING'/); assert.match(sql, /required_by>clock_timestamp/);
      if (!pending || values[1] !== 'owner') return [];
      pending = false; return [{ id: 'requirement' }];
    },
    $executeRaw: async () => 1,
    auditLog: { create: async () => { audits++; return { id: 'event' }; } },
  } as unknown as Tx;
  const owner: Principal = { id: 'owner', sessionId: 'session', role: 'ORPHANAGE', approval: 'APPROVED', verified: true };
  await cancelPendingRequirement(tx, owner, 'requirement', 'trace');
  await assert.rejects(cancelPendingRequirement(tx, owner, 'requirement', 'trace'), (error: unknown) => error instanceof AuthError && error.status === 409);
  assert.equal(audits, 1);
});

function recoveryFixture(options: { status?: string; delivery?: string; expired?: boolean; active?: boolean; available?: boolean } = {}) {
  let status = options.status ?? 'IN_PROGRESS';
  let sql = '';
  let notificationSql = '';
  const audits: Array<{ to_state: string }> = [];
  const notifications: string[] = [];
  const tx = {
    $queryRaw: async (query: Prisma.Sql | TemplateStringsArray) => {
      if (Array.isArray(query)) return [{ available: options.available !== false }];
      const q = query as Prisma.Sql; sql = q.text;
      if (!['ACCEPTED', 'IN_PROGRESS'].includes(status) || !['CANCELLED', 'REJECTED'].includes(options.delivery ?? 'CANCELLED') || options.active) return [];
      const next = q.values[0] ? 'CANCELLED' : options.expired ? 'EXPIRED' : 'PENDING';
      const previous = status; status = next;
      return [{ id: 'requirement', owner: 'recipient', donor: 'donor', previous, next, reservation: 'reservation' }];
    },
    $executeRaw: async (query: Prisma.Sql) => { notificationSql = query.text; return 1; },
    auditLog: { create: async ({ data }: { data: { to_state: string } }) => { audits.push(data); return { id: 'event' }; } },
    notification: { createMany: async ({ data }: { data: Array<{ kind: string }> }) => { notifications.push(...data.map(row => row.kind)); return { count: data.length }; } },
  } as unknown as Tx;
  return { tx, audits, notifications, get status() { return status; }, get sql() { return sql; }, get notificationSql() { return notificationSql; } };
}

test('a cancelled or rejected attempt reopens only once when still needed', async () => {
  for (const delivery of ['CANCELLED', 'REJECTED']) {
    const f = recoveryFixture({ delivery });
    await recoverRequirement(f.tx, 'delivery', 'donor', 'trace');
    await recoverRequirement(f.tx, 'delivery', 'donor', 'trace');
    assert.equal(f.status, 'PENDING'); assert.equal(f.audits.length, 1);
    assert.ok(f.notifications.includes('FOOD_REQUIREMENT_PENDING'));
    assert.match(f.sql, /FOR UPDATE OF r/); assert.match(f.sql, /NOT EXISTS/);
  }
});
test('reopened requirements preserve urgent discovery when the feature is enabled', async () => {
  const previous = env.FOOD_REQUIREMENTS_ENABLED;
  env.FOOD_REQUIREMENTS_ENABLED = true;
  try {
    const f = recoveryFixture();
    await recoverRequirement(f.tx, 'delivery', 'donor', 'trace');
    assert.match(f.notificationSql, /CASE WHEN r\.urgent THEN 'FOOD_REQUIREMENT_URGENT'/);
    assert.match(f.notificationSql, /ST_DWithin/);
    assert.match(f.notificationSql, /ON CONFLICT\(owner_id,event_id\) DO NOTHING/);
  } finally { env.FOOD_REQUIREMENTS_ENABLED = previous; }
});
test('recipient cancellation and elapsed needed-by time do not reopen', async () => {
  const cancelled = recoveryFixture();
  await recoverRequirement(cancelled.tx, 'delivery', 'recipient', 'trace', true);
  assert.equal(cancelled.status, 'CANCELLED');
  const expired = recoveryFixture({ expired: true });
  await recoverRequirement(expired.tx, 'delivery', null, 'trace');
  assert.equal(expired.status, 'EXPIRED');
});
test('active attempts, reassignment and fulfilled requirements do not reopen', async () => {
  for (const options of [{ delivery: 'AWAITING_CLAIM' }, { active: true }, { status: 'FULFILLED' }, { status: 'CANCELLED' }]) {
    const f = recoveryFixture(options);
    await recoverRequirement(f.tx, 'delivery', null, 'trace');
    assert.equal(f.audits.length, 0);
  }
});
test('expiry sweep records one event and notification per newly expired request', async () => {
  let pending = true; let events = 0; let notified = 0;
  const tx = {
    $queryRaw: async (query: TemplateStringsArray) => {
      const sql = query.join('?');
      if (sql.includes('to_regclass')) return [{ available: true }];
      assert.match(sql, /FOR UPDATE SKIP LOCKED/); assert.match(sql, /required_by<=clock_timestamp\(\)/);
      if (!pending) return []; pending = false; return [{ id: 'requirement', owner: 'recipient' }];
    },
    $executeRaw: async () => 1,
    auditLog: { create: async () => { events++; return { id: 'event' }; } },
    notification: { create: async () => { notified++; } },
  } as unknown as Tx;
  await expirePendingRequirements(tx, 'trace'); await expirePendingRequirements(tx, 'trace');
  assert.equal(events, 1); assert.equal(notified, 1);
});
