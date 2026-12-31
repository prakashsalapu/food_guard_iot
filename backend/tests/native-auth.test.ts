import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

const { app } = await import('../src/app.js');

test('native authentication rejects browser origins, ambient cookies and non-JSON bodies', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test listener');
    const url = `http://127.0.0.1:${address.port}/api/v1/auth/native/login`;
    const cases: Record<string, string>[] = [
      { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      { 'Content-Type': 'application/json', Cookie: 'fg_refresh=example' },
      { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
      { 'Content-Type': 'text/plain' },
    ];
    for (const headers of cases) {
      const response = await fetch(url, { method: 'POST', headers, body: '{}' });
      assert.equal(response.status, 403);
    }
    for (const path of ['start', 'credential', 'link', 'register']) {
      const denied = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/native/google/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'fg_refresh=example' }, body: '{}' });
      assert.equal(denied.status, 403, 'native Google never accepts ambient browser credentials');
    }
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 400);
    const invalid = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/native/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proof: 'a'.repeat(43), email: 'bad', role: 'DONOR', displayName: '', adultContact: '12', servicePoint: { lat: 100, lng: 0 }, policyAccepted: false }) });
    assert.equal(invalid.status, 400);
    const body = await invalid.json() as { details: { field: string; message: string }[] };
    for (const field of ['email', 'displayName', 'adultContact', 'servicePoint.lat', 'policyAccepted']) assert.ok(body.details.some(item => item.field === field && item.message));
    const web = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.example' }, body: '{}' });
    assert.equal(web.status, 403);
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

test('native refresh rotates the session and replay revokes its family', async () => {
  const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
  const { digest, signAccess, verifyAccess } = await import('../src/auth/security.js');
  const db = getPrisma();
  const originalLookup = db.session.findUnique, originalUpdate = db.session.updateMany, originalTransaction = db.$transaction;
  const initialToken = 'a'.repeat(43);
  const user = { id: 'user-one', email: 'person@example.org', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() };
  type Row = { id: string; user_id: string; family_id: string; refresh_digest: string; user: typeof user; revoked_at: Date | null; consumed_at: Date | null; expires_at: Date; created_at: Date; user_agent: string | null };
  type Lookup = { where: { refresh_digest?: string; id?: string } };
  type Update = { where: { id?: string; family_id?: string }; data: Partial<Row> };
  const rows = new Map<string, Row>();
  rows.set(digest(initialToken), { id: 'session-one', user_id: user.id, family_id: 'family-one', refresh_digest: digest(initialToken), user, revoked_at: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), created_at: new Date(), user_agent: null });
  const lookup = async ({ where }: Lookup) => where.refresh_digest ? rows.get(where.refresh_digest) ?? null : [...rows.values()].find(row => row.id === where.id) ?? null;
  const update = async ({ where, data }: Update) => {
    const targets = [...rows.values()].filter(row => where.id ? row.id === where.id && !row.consumed_at && !row.revoked_at : row.family_id === where.family_id && !row.revoked_at);
    for (const row of targets) Object.assign(row, data);
    return { count: targets.length };
  };
  const tx = { $queryRaw: async () => [], user: { findUnique: async () => user }, session: { findUnique: lookup, updateMany: update, create: async ({ data }: { data: Row }) => { rows.set(data.refresh_digest, { ...data, user, revoked_at: null, consumed_at: null }); return data; } } };
  db.session.findUnique = lookup as unknown as typeof originalLookup;
  db.session.updateMany = update as unknown as typeof originalUpdate;
  db.$transaction = (async (callback: (tx: unknown) => Promise<unknown>) => callback(tx)) as unknown as typeof originalTransaction;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/api/v1/auth/native/refresh`;
    const post = (refreshToken: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
    const first = await post(initialToken); assert.equal(first.status, 200);
    const payload = await first.json() as { data: { refreshToken: string; accessToken: string } };
    assert.notEqual(payload.data.refreshToken, initialToken);
    assert.equal(verifyAccess(payload.data.accessToken).userId, user.id);
    const mismatch = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/native/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signAccess('other-user', 'session-one')}` }, body: JSON.stringify({ refreshToken: payload.data.refreshToken }) });
    assert.equal(mismatch.status, 401);
    assert.equal(rows.get(digest(payload.data.refreshToken))?.revoked_at, null);
    assert.equal((await post(initialToken)).status, 401);
    assert.ok(rows.get(digest(payload.data.refreshToken))?.revoked_at);
    assert.equal((await post(payload.data.refreshToken)).status, 401);
    const otherToken = 'b'.repeat(43);
    rows.set(digest(otherToken), { id: 'session-two', user_id: user.id, family_id: 'family-two', refresh_digest: digest(otherToken), user, revoked_at: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), created_at: new Date(), user_agent: null });
    const second = await post(otherToken); assert.equal(second.status, 200);
    const secondPayload = await second.json() as { data: { refreshToken: string; accessToken: string } };
    const signOut = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/native/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secondPayload.data.accessToken}` }, body: JSON.stringify({ refreshToken: secondPayload.data.refreshToken }) });
    assert.equal(signOut.status, 204);
    assert.equal((await post(secondPayload.data.refreshToken)).status, 401);
  } finally {
    db.session.findUnique = originalLookup; db.session.updateMany = originalUpdate; db.$transaction = originalTransaction;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});
