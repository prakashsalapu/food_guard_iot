import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { postLocation } from '../src/deliveries/service.js';
import type { Tx } from '../src/donations/repository.js';

test('GPS upload is bounded by the latest current volunteer assignment and freshness', async () => {
  const db = getPrisma(), original = db.$transaction;
  const accepted = Date.now() - 10000;
  const actor = { id: 'volunteer', sessionId: 'session', role: 'VOLUNTEER' as const, approval: 'APPROVED' as const, verified: true };
  let queryChecked = false, last = -Infinity;
  const job = { id: 'delivery', status: 'ASSIGNED', volunteer_id: actor.id, orphanage_id: 'recipient', donation_id: 'food', donation: { donor_id: 'donor' } };
  const tx = {
    $queryRaw: async (q: TemplateStringsArray | { strings: readonly string[]; values: unknown[] }) => {
      const sql = Array.from('strings' in q ? q.strings : q).join('?');
      if (sql.includes('SELECT u.role, u.approval')) return [{ role: actor.role, approval: actor.approval, verified_at: new Date(), user_id: actor.id, expires_at: new Date(Date.now() + 60000) }];
      if (sql.includes('INSERT INTO location_history')) {
        assert.match(sql, /MAX\(a\.timestamp\)/); assert.match(sql, /a\.actor_id=j\.volunteer_id/);
        assert.match(sql, /a\.from_state='AWAITING_CLAIM'/); assert.match(sql, /a\.to_state='ASSIGNED'/);
        assert.match(sql, /interval '60 seconds'/); assert.match(sql, /interval '30 seconds'/); assert.match(sql, /MAX\(l\.captured_at\)/);
        const captured = Date.parse(String((q as { values: unknown[] }).values[1]));
        queryChecked = true;
        if (captured >= accepted && captured <= Date.now() + 30000 && captured >= Date.now() - 60000 && captured > last) { last = captured; return [{ id: 'gps', capturedAt: new Date(captured), receivedAt: new Date() }]; }
        return [];
      }
      if (sql.includes('AS cause')) return [{ cause: null, critical: false }];
      return [{ id: 'delivery' }];
    },
    delivery: { findUniqueOrThrow: async () => job },
    auditLog: { create: async () => ({ id: 'event' }) },
    outbox: { create: async () => ({}) },
  } as unknown as Tx;
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as typeof original;
  const upload = (timestamp: number) => postLocation(actor, job.id, { consent: true, lat: 12, lng: 77, accuracyM: 5, capturedAt: new Date(timestamp).toISOString() }, 'trace');
  try {
    await upload(accepted + 1000); assert.equal(queryChecked, true);
    await assert.rejects(upload(accepted - 1000), /outside custody/);
    const future = Date.now() + 11000;
    await upload(future);
    await assert.rejects(upload(future), /outside custody/);
    await assert.rejects(upload(future - 1000), /outside custody/);
    await assert.rejects(upload(Date.now() + 31000), /outside custody/);
    await assert.rejects(upload(Date.now() - 61000), /outside custody/);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});
