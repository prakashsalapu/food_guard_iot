import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { requirementRouter } from '../src/allocation/requirements.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { signAccess } from '../src/auth/security.js';
import { authError } from '../src/auth/routes.js';
import { Prisma } from '../src/generated/prisma/client.js';
import type { Tx } from '../src/donations/repository.js';

test('request pages apply server filters, stable keyset cursors and bounded reads', async () => {
  const db = getPrisma();
  const originalTx = db.$transaction, originalSession = db.session.findUnique;
  const donor = '10000000-0000-4000-8000-000000000001';
  const session = '10000000-0000-4000-8000-000000000002';
  const queries: Prisma.Sql[] = [];
  const first = { id: '10000000-0000-4000-8000-000000000003', urgent: true, distanceM: 500, cursorCreated: '2026-01-01T00:00:00.123456Z', cursorNeeded: '2099-01-01T00:00:00.123456Z' };
  const second = { ...first, id: '10000000-0000-4000-8000-000000000004', urgent: false };
  const tx = { $queryRaw: async (query: Prisma.Sql | TemplateStringsArray) => {
    if (Array.isArray(query)) return [{ role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), user_id: donor, expires_at: new Date(Date.now() + 60000) }];
    queries.push(query as Prisma.Sql);
    return queries.length === 1 ? [first, second] : [second];
  } } as unknown as Tx;
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof originalTx;
  db.session.findUnique = (async () => ({ user_id: donor, family_id: session, revoked_at: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), last_seen_at: new Date(), user: { email: 'test@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } })) as unknown as typeof originalSession;
  const app = express();
  app.use('/food-requirements', requirementRouter);
  app.use(((error, _req, res, _next) => { const result = authError(error, 'test'); res.status(result?.status ?? 500).json(result?.body ?? {}); }) as express.ErrorRequestHandler);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const root = `http://127.0.0.1:${address.port}/food-requirements`;
  const headers = { Authorization: `Bearer ${signAccess(donor, session)}` };
  try {
    const response = await fetch(`${root}?limit=1&sort=priority&status=PENDING&search=bread`, { headers });
    assert.equal(response.status, 200);
    const page = await response.json() as { data: Array<{ id: string }>; nextCursor: string };
    assert.deepEqual(page.data.map(row => row.id), [first.id]); assert.ok(page.nextCursor);
    const response2 = await fetch(`${root}?limit=1&sort=priority&status=PENDING&search=bread&cursor=${encodeURIComponent(page.nextCursor)}`, { headers });
    assert.equal(response2.status, 200);
    const page2 = await response2.json() as { data: Array<{ id: string }>; nextCursor: string | null };
    assert.deepEqual(page2.data.map(row => row.id), [second.id]); assert.equal(page2.nextCursor, null);
    assert.match(queries[0]!.text, /ST_DWithin/); assert.match(queries[0]!.text, /strpos/); assert.match(queries[0]!.text, /LIMIT/);
    assert.match(queries[1]!.text, /CASE WHEN urgent THEN 0 ELSE 1 END,required_by,COALESCE/);
    assert.ok(queries[1]!.values.includes(first.cursorNeeded));
    assert.equal((await fetch(`${root}?sort=distance&cursor=${encodeURIComponent(page.nextCursor)}`, { headers })).status, 400);
    assert.equal((await fetch(`${root}?cursor=invalid`, { headers })).status, 400);
    assert.equal(queries.length, 2);
  } finally {
    db.$transaction = originalTx; db.session.findUnique = originalSession;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});
