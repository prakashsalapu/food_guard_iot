import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
process.env.JWT_SECRET = 'test-only-signing-key-with-more-than-thirty-two-characters';
const { app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { signAccess, csrfFor, digest } = await import('../src/auth/security.js');
const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const { issueSession } = await import('../src/auth/service.js');
const { verifyAccess } = await import('../src/auth/security.js');
import type { Tx } from '../src/auth/repository.js';

test('new sign-ins create independent sessions without revoking earlier devices', async () => {
  const user = { id: randomUUID(), email: 'user@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date(), password_hash: null };
  const created: string[] = [];
  const tx = {
    $queryRaw: async () => [],
    user: { findUnique: async () => user },
    session: { create: async () => { const id = randomUUID(); created.push(id); return { id }; } },
  } as unknown as Tx;
  const before = Date.now();
  const first = await issueSession(user, tx);
  const second = await issueSession(user, tx);
  assert.equal(created.length, 2);
  assert.notEqual(created[0], created[1]);
  assert.notEqual(first.audit.familyId, second.audit.familyId);
  assert.equal(first.audit.userId, user.id);
  assert.ok(+first.audit.issuedAt >= before && +first.audit.issuedAt <= Date.now());
  assert.equal(verifyAccess(first.data.accessToken).sessionId, created[0]);
  assert.equal(verifyAccess(second.data.accessToken).sessionId, created[1]);
});

test('replaced sessions cannot read notifications, transmit location, refresh or log out newer sessions', async () => {
  const db = getPrisma();
  const originalLookup = db.session.findUnique;
  const originalCount = db.notification.count;
  let reads = 0;
  const oldId = randomUUID(), newId = randomUUID(), userId = randomUUID(), deliveryId = randomUUID();
  const oldRefresh = 'a'.repeat(43), newRefresh = 'b'.repeat(43);
  let role = 'DONOR';
  db.session.findUnique = (async (args: { where: { id?: string; refresh_digest?: string } }) => {
    const old = args.where.id === oldId || args.where.refresh_digest === digest(oldRefresh);
    return { id: old ? oldId : newId, user_id: userId, family_id: old ? 'old-family' : 'new-family', refresh_digest: digest(old ? oldRefresh : newRefresh), revoked_at: old ? new Date() : null, revoked_reason: old ? 'REPLACED' : null, consumed_at: null, last_seen_at: new Date(), expires_at: new Date(Date.now() + 60000), user: { email: 'user@example.com', role, approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } };
  }) as unknown as typeof originalLookup;
  db.notification.count = (async () => { reads++; return 3; }) as unknown as typeof originalCount;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  try {
    for (role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
      const oldHeaders = { Authorization: `Bearer ${signAccess(userId, oldId)}`, Origin: env.FRONTEND_ORIGIN, 'Content-Type': 'application/json', Cookie: `fg_refresh=${oldRefresh}`, 'X-CSRF-Token': csrfFor(oldId, digest(oldRefresh)) };
      for (const [path, method, body] of [['/notifications/unread-count', 'GET', undefined], [`/deliveries/${deliveryId}/location`, 'POST', '{}'], ['/auth/csrf', 'GET', undefined], ['/auth/refresh', 'POST', '{}'], ['/auth/logout', 'POST', '{}']] as const) {
        const response = await fetch(base + path, { method, headers: oldHeaders, body });
        assert.equal(response.status, 401, `${role} ${path}`);
        assert.equal((await response.json()).code, 'SESSION_REPLACED');
      }
      const active = await fetch(base + '/notifications/unread-count', { headers: { Authorization: `Bearer ${signAccess(userId, newId)}` } });
      assert.equal(active.status, 200);
      assert.equal((await active.json()).data.unread, 3);
    }
    assert.equal(reads, 4, 'Only the new session may reach notification data.');
  } finally {
    db.session.findUnique = originalLookup; db.notification.count = originalCount;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});

