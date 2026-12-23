import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { promises as dns } from 'node:dns';
import bcrypt from 'bcrypt';
import { app } from '../src/app.js';
import { recordLogin } from '../src/auth/account-activity.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { csrfFor, digest, signAccess } from '../src/auth/security.js';
import { logout, refresh } from '../src/auth/service.js';
import type { Tx } from '../src/auth/repository.js';
import { env } from '../src/config/env.js';
import { googleFixture, testAudience } from './google-fixture.js';

test('login audit is idempotent, contains only safe metadata and never throws on write failure', async () => {
  const db = getPrisma();
  const original = db.auditLog.createMany;
  const originalError = console.error;
  const calls: Array<{ data: unknown; skipDuplicates?: boolean }> = [];
  db.auditLog.createMany = (async (input: { data: unknown; skipDuplicates?: boolean }) => {
    calls.push(input);
    throw new Error('connection failed');
  }) as unknown as typeof original;
  console.error = () => {};
  const audit = { userId: randomUUID(), familyId: randomUUID(), issuedAt: new Date() };
  try {
    assert.doesNotThrow(() => recordLogin(audit, 'GOOGLE'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.skipDuplicates, true);
    const entry = (calls[0]!.data as Array<Record<string, unknown>>)[0]!;
    assert.equal(entry.actor_id, audit.userId);
    assert.equal(entry.timestamp, audit.issuedAt);
    assert.equal(entry.reason, 'GOOGLE');
    assert.deepEqual(Object.keys(entry).sort(), ['actor_id', 'entity_id', 'entity_type', 'id', 'reason', 'request_id', 'timestamp', 'to_state']);
  } finally {
    db.auditLog.createMany = original;
    console.error = originalError;
    await disconnectDatabase();
  }
});

test('audit writes are asynchronous and repeated events retain one timestamped record', async () => {
  const db = getPrisma();
  const original = db.auditLog.createMany;
  const entries = new Map<string, { id: string; reason: string; timestamp: Date }>();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  db.auditLog.createMany = (async (input: { data: Array<{ id: string; reason: string; timestamp: Date }>; skipDuplicates: boolean }) => {
    await gate;
    for (const entry of input.data) if (!entries.has(entry.id)) entries.set(entry.id, entry);
    return { count: 1 };
  }) as unknown as typeof original;
  const audit = { userId: randomUUID(), familyId: randomUUID(), issuedAt: new Date('2026-12-23T02:11:00.000Z') };
  const google = { ...audit, familyId: randomUUID() };
  try {
    recordLogin(audit, 'PASSWORD'); recordLogin(audit, 'PASSWORD'); recordLogin(google, 'GOOGLE');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(entries.size, 0, 'the caller does not wait for the database');
    release();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(entries.size, 2);
    assert.equal(entries.get(audit.familyId)?.reason, 'PASSWORD');
    assert.equal(entries.get(google.familyId)?.reason, 'GOOGLE');
    assert.equal(entries.get(audit.familyId)?.timestamp.toISOString(), '2026-12-23T02:11:00.000Z');
  } finally { release(); db.auditLog.createMany = original; await disconnectDatabase(); }
});

test('refresh rotates within the same family without recording a login', async () => {
  const db = getPrisma();
  const lookup = db.session.findUnique, transaction = db.$transaction, auditWrite = db.auditLog.createMany;
  const user = { id: randomUUID(), email: 'person@gmail.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date(), password_hash: null };
  const old = { id: randomUUID(), user_id: user.id, family_id: randomUUID(), revoked_at: null, revoked_reason: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), user_agent: null, created_at: new Date(), user };
  let family: string | undefined, writes = 0;
  const tx = { $queryRaw: async () => [], user: { findUnique: async () => user }, session: {
    findUnique: async () => old, updateMany: async () => ({ count: 1 }),
    create: async (args: { data: { family_id: string } }) => { family = args.data.family_id; return {}; },
  } } as unknown as Tx;
  db.session.findUnique = (async () => old) as unknown as typeof lookup;
  db.$transaction = (async (run: (client: Tx) => Promise<unknown>) => run(tx)) as unknown as typeof transaction;
  db.auditLog.createMany = (async () => { writes++; return { count: 1 }; }) as unknown as typeof auditWrite;
  try {
    await refresh('refresh-token');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(family, old.family_id);
    assert.equal(writes, 0);
  } finally { db.session.findUnique = lookup; db.$transaction = transaction; db.auditLog.createMany = auditWrite; await disconnectDatabase(); }
});

test('password sign-in responds while audit writes are pending and failures stay isolated', async () => {
  const db = getPrisma();
  const lookup = db.user.findFirst, transaction = db.$transaction, auditWrite = db.auditLog.createMany;
  const originalFetch = globalThis.fetch, resolveMx = dns.resolveMx, originalLog = console.error;
  const password = 'Foodguard-Test-123!';
  const user = { id: randomUUID(), email: 'person@gmail.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date(), password_hash: await bcrypt.hash(password, 4), password_policy_version: 1 };
  const recorded: Array<{ id: string; reason: string; timestamp: Date }> = [];
  let rejectWrite!: (reason?: unknown) => void;
  const pending = new Promise<never>((_resolve, reject) => { rejectWrite = reject; });
  const tx = { $queryRaw: async () => [], user: { findUnique: async () => user },
    signupVerification: { findUnique: async () => null, upsert: async () => ({}) },
    session: { create: async () => ({ id: randomUUID() }) } } as unknown as Tx;
  db.user.findFirst = (async () => user) as unknown as typeof lookup;
  db.$transaction = (async (run: (client: Tx) => Promise<unknown>) => run(tx)) as unknown as typeof transaction;
  db.auditLog.createMany = (async (input: { data: Array<{ id: string; reason: string; timestamp: Date }> }) => { recorded.push(input.data[0]!); return pending; }) as unknown as typeof auditWrite;
  dns.resolveMx = (async () => [{ exchange: 'mail.example.com', priority: 10 }]) as typeof resolveMx;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => String(input).startsWith('https://api.pwnedpasswords.com/')
    ? new Response(`${'0'.repeat(35)}:0`, { status: 200 }) : String(input).startsWith('https://raw.githubusercontent.com/')
      ? new Response('', { status: 503 }) : originalFetch(input, init)) as typeof fetch;
  console.error = () => {};
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  try {
    const start = Date.now();
    for (let i = 0; i < 2; i++) {
      const response: Response = await originalFetch(`http://127.0.0.1:${address.port}/api/v1/auth/login`, { method: 'POST', headers: { Origin: env.FRONTEND_ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, password }), signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      assert.equal(JSON.stringify(await response.json()).includes(password), false);
    }
    assert.equal(recorded.length, 2);
    assert.notEqual(recorded[0]!.id, recorded[1]!.id);
    assert.ok(recorded.every(entry => entry.reason === 'PASSWORD' && +entry.timestamp >= start && +entry.timestamp <= Date.now()));
    rejectWrite(new Error('audit unavailable'));
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    rejectWrite(new Error('test ended')); globalThis.fetch = originalFetch; dns.resolveMx = resolveMx; console.error = originalLog;
    db.user.findFirst = lookup; db.$transaction = transaction; db.auditLog.createMany = auditWrite;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});

test('Google sign-in succeeds while its audit write is pending', async () => {
  const db = getPrisma();
  const flowLookup = db.googleFlow.findFirst, identityLookup = db.providerIdentity.findUnique;
  const transaction = db.$transaction, auditWrite = db.auditLog.createMany, resolveMx = dns.resolveMx;
  const originalFetch = globalThis.fetch, originalClient = env.GOOGLE_CLIENT_ID, originalLog = console.error;
  const fixture = googleFixture();
  const user = { id: randomUUID(), email: 'person@gmail.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date(), password_hash: null, password_policy_version: 1 };
  const flowId = randomUUID(), cookie = 'a'.repeat(43);
  const credential = fixture.token(csrfFor(flowId, digest(cookie)), { email: user.email, hd: undefined });
  const recorded: Array<{ reason: string; timestamp: Date }> = [];
  let rejectWrite!: (reason?: unknown) => void;
  const pending = new Promise<never>((_resolve, reject) => { rejectWrite = reject; });
  const tx = { $queryRaw: async () => [], user: { findUnique: async () => user },
    googleFlow: { updateMany: async () => ({ count: 1 }), deleteMany: async () => ({ count: 1 }) },
    providerIdentity: { findUnique: async () => ({ user_id: user.id }) },
    session: { create: async () => ({ id: randomUUID() }) } } as unknown as Tx;
  db.googleFlow.findFirst = (async () => ({ id: flowId })) as unknown as typeof flowLookup;
  db.providerIdentity.findUnique = (async () => ({ user: { email: user.email } })) as unknown as typeof identityLookup;
  db.$transaction = (async (run: (client: Tx) => Promise<unknown>) => run(tx)) as unknown as typeof transaction;
  db.auditLog.createMany = (async (input: { data: Array<{ reason: string; timestamp: Date }> }) => { recorded.push(input.data[0]!); return pending; }) as unknown as typeof auditWrite;
  dns.resolveMx = (async () => [{ exchange: 'mail.example.com', priority: 10 }]) as typeof resolveMx;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => String(input).startsWith('https://raw.githubusercontent.com/') ? new Response('', { status: 503 }) : originalFetch(input, init)) as typeof fetch;
  env.GOOGLE_CLIENT_ID = testAudience; console.error = () => {};
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  try {
    const start = Date.now();
    const response = await originalFetch(`http://127.0.0.1:${address.port}/api/v1/auth/google/credential`, { method: 'POST', headers: { Origin: env.FRONTEND_ORIGIN, 'Content-Type': 'application/json', Cookie: `fg_google=${cookie}`, 'X-Google-Flow': flowId }, body: JSON.stringify({ credential }), signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.step, 'authenticated');
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0]!.reason, 'GOOGLE');
    assert.ok(+recorded[0]!.timestamp >= start && +recorded[0]!.timestamp <= Date.now());
    rejectWrite(new Error('audit unavailable')); await new Promise(resolve => setImmediate(resolve));
  } finally {
    rejectWrite(new Error('test ended')); fixture.restore(); env.GOOGLE_CLIENT_ID = originalClient;
    globalThis.fetch = originalFetch; dns.resolveMx = resolveMx; console.error = originalLog;
    db.googleFlow.findFirst = flowLookup; db.providerIdentity.findUnique = identityLookup; db.$transaction = transaction; db.auditLog.createMany = auditWrite;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});

test('account activity is inaccessible without administrator authentication', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/users/${randomUUID()}/account-activity`);
    assert.equal(response.status, 401);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('admin user listing returns global counts and batched recorded logins', async () => {
  const db = getPrisma();
  const sessionLookup = db.session.findUnique, list = db.user.findMany, group = db.auditLog.groupBy, raw = db.$queryRaw;
  const admin = randomUUID(), session = randomUUID(), first = randomUUID(), second = randomUUID();
  const registered = new Date('2026-12-20T00:00:00Z'), loginTime = new Date('2026-12-22T12:00:00Z');
  let groupCalls = 0;
  db.session.findUnique = (async () => ({ user_id: admin, family_id: randomUUID(), revoked_at: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), last_seen_at: new Date(), user: { email: 'admin@example.com', role: 'ADMIN', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } })) as unknown as typeof sessionLookup;
  db.user.findMany = (async () => [first, second].map(id => ({ id, email: 'person@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: registered, created_at: registered, profile: null }))) as unknown as typeof list;
  db.$queryRaw = (async () => [{ total: 5, active: 3, suspended: 1, newThisWeek: 2 }]) as unknown as typeof raw;
  db.auditLog.groupBy = (async () => { groupCalls++; return [{ entity_id: first, _max: { timestamp: loginTime } }]; }) as unknown as typeof group;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  try {
    const url = `http://127.0.0.1:${address.port}/api/v1/admin/users`;
    assert.equal((await fetch(url)).status, 401);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${signAccess(admin, session)}` } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.summary, { total: 5, active: 3, suspended: 1, newThisWeek: 2 });
    assert.equal(result.data[0].createdAt, registered.toISOString());
    assert.equal(result.data[0].lastLogin, loginTime.toISOString());
    assert.equal(result.data[1].lastLogin, null);
    assert.equal(groupCalls, 1);
    db.$queryRaw = (async () => { throw new Error('summary unavailable'); }) as unknown as typeof raw;
    db.auditLog.groupBy = (async () => { throw new Error('audit unavailable'); }) as unknown as typeof group;
    const degraded = await fetch(url, { headers: { Authorization: `Bearer ${signAccess(admin, session)}` } });
    assert.equal(degraded.status, 200);
    const fallback = await degraded.json();
    assert.equal(fallback.data.length, 2);
    assert.equal(fallback.summary, null);
    assert.equal(fallback.lastLoginAvailable, false);
    db.$queryRaw = (() => new Promise(() => {})) as unknown as typeof raw;
    db.auditLog.groupBy = (() => new Promise(() => {})) as unknown as typeof group;
    const directory = await fetch(`${url}?includeStats=false`, { headers: { Authorization: `Bearer ${signAccess(admin, session)}` }, signal: AbortSignal.timeout(2000) });
    assert.equal(directory.status, 200);
    assert.equal((await directory.json()).data.length, 2);
  } finally {
    db.session.findUnique = sessionLookup; db.user.findMany = list; db.auditLog.groupBy = group; db.$queryRaw = raw;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});

test('only an administrator can read account activity', async () => {
  const db = getPrisma();
  const sessionLookup = db.session.findUnique, userLookup = db.user.findUnique, query = db.$queryRaw;
  const userId = randomUUID(), sessionId = randomUUID(), targetId = randomUUID();
  let role = 'DONOR';
  let queries = 0;
  db.session.findUnique = (async () => ({ user_id: userId, family_id: randomUUID(), revoked_at: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), last_seen_at: new Date(), user: { email: 'user@example.com', role, approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } })) as unknown as typeof sessionLookup;
  db.user.findUnique = (async () => ({ id: targetId })) as unknown as typeof userLookup;
  db.$queryRaw = (async () => { queries++; return [{ result: { lastLogin: null, lastLogout: null, totalLogins: 0, total: 0, items: [] } }]; }) as unknown as typeof query;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/v1/admin/users/${targetId}/account-activity`;
  try {
    const headers = { Authorization: `Bearer ${signAccess(userId, sessionId)}` };
    assert.equal((await fetch(url, { headers })).status, 403);
    assert.equal(queries, 0);
    role = 'ADMIN';
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.totalLogins, 0);
    assert.equal(queries, 1);
  } finally {
    db.session.findUnique = sessionLookup; db.user.findUnique = userLookup; db.$queryRaw = query;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});

test('explicit logout marks the affected family as manual', async () => {
  const db = getPrisma();
  const transaction = db.$transaction;
  const family = randomUUID();
  let update: unknown;
  const tx = { $queryRaw: async () => [], session: {
    findUnique: async () => ({ family_id: family }),
    updateMany: async (args: unknown) => { update = args; return { count: 1 }; },
  } } as unknown as Tx;
  db.$transaction = (async (run: (client: Tx) => Promise<unknown>) => run(tx)) as unknown as typeof transaction;
  try {
    await logout('test-token');
    assert.deepEqual((update as { where: unknown }).where, { family_id: family, revoked_at: null });
    assert.equal((update as { data: { revoked_reason: string } }).data.revoked_reason, 'MANUAL_LOGOUT');
  } finally {
    db.$transaction = transaction; await disconnectDatabase();
  }
});
