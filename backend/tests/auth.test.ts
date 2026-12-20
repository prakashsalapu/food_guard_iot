import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-only-signing-key-with-more-than-thirty-two-characters';
const { app } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { signAccess, verifyAccess, csrfFor, digest, approvedOrigin } = await import('../src/auth/security.js');
const { registerSchema, signupCompletionSchema, password } = await import('../src/auth/schemas.js');
const { requireOwner } = await import('../src/auth/middleware.js');
const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const { AuthError } = await import('../src/auth/service.js');
const { authError } = await import('../src/auth/routes.js');
const { Prisma } = await import('../src/generated/prisma/client.js');

test('session-pool exhaustion returns 503 without treating unrelated database errors as outages', () => {
  const poolFull = new Prisma.PrismaClientKnownRequestError('driver error', { code: 'P2039', clientVersion: 'test', meta: { driverAdapterError: { cause: { originalCode: 'XX000', originalMessage: 'max clients reached - in Session mode max clients are limited to pool_size' } } } });
  const unrelated = new Prisma.PrismaClientKnownRequestError('driver error', { code: 'P2039', clientVersion: 'test', meta: { driverAdapterError: { cause: { originalCode: 'XX000', originalMessage: 'different database problem' } } } });
  assert.equal(authError(poolFull, 'trace')?.status, 503);
  assert.equal(authError(unrelated, 'trace'), null);
});

test('database outages return 503 without misclassifying a valid bearer as expired', async () => {
  const session = env.DATABASE_URL ? getPrisma().session : null;
  const lookup = session?.findUnique;
  const originalLog = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => { logged.push(args); };
  if (session) session.findUnique = () => { throw Object.assign(new Error('sensitive connection details'), { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: 'XX000', originalMessage: 'sensitive connection details' } } } }); };
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/me`, {
      headers: { Authorization: `Bearer ${signAccess('user-id', 'session-id')}` },
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, 'TEMPORARILY_UNAVAILABLE');
    if (session) {
      assert.equal(logged.length, 1);
      const detail = JSON.parse(String(logged[0][0])) as { prismaCode?: string; sqlState?: string };
      assert.equal(detail.prismaCode, 'P2010');
      assert.equal(detail.sqlState, 'XX000');
      assert.equal(JSON.stringify(logged).includes('sensitive connection details'), false);
    }
  } finally {
    console.error = originalLog;
    if (session && lookup) session.findUnique = lookup;
    await new Promise<void>(resolve => server.close(() => resolve()));
    await disconnectDatabase();
  }
});

test('a failed session activity update does not block an authenticated request', async () => {
  const db = getPrisma();
  const lookup = db.session.findUnique, update = db.session.updateMany, originalLog = console.error;
  const id = 'a0000000-0000-4000-8000-000000000001', sessionId = 'a0000000-0000-4000-8000-000000000002';
  let writes = 0;
  db.session.findUnique = (async () => ({ user_id: id, family_id: 'family', revoked_at: null, consumed_at: null, expires_at: new Date(Date.now() + 60000), last_seen_at: null, user: { email: 'user@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } })) as unknown as typeof lookup;
  db.session.updateMany = (async () => { writes++; throw new Error('sensitive details'); }) as unknown as typeof update;
  console.error = () => {};
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/me`, { headers: { Authorization: `Bearer ${signAccess(id, sessionId)}` } });
    assert.equal(response.status, 200);
    assert.equal(writes, 1);
  } finally {
    db.session.findUnique = lookup; db.session.updateMany = update; console.error = originalLog;
    await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase();
  }
});

test('refresh dependency failures do not consume the invalid-credential rate limit', async () => {
  const db = getPrisma(); const lookup = db.session.findUnique;
  db.session.findUnique = (async () => { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Unavailable'); }) as unknown as typeof lookup;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  try {
    for (let i = 0; i < 21; i++) {
      const response: Response = await fetch(`http://127.0.0.1:${address.port}/api/v1/auth/refresh`, { method: 'POST', headers: { Origin: env.FRONTEND_ORIGIN, Cookie: `fg_refresh=${'a'.repeat(43)}` } });
      assert.equal(response.status, 503);
    }
  } finally { db.session.findUnique = lookup; await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase(); }
});

test('public registration excludes admin and rejects mass assignment', () => {
  const input = { policyAccepted: true, email: '  PERSON@Example.Org ', password: 'A-secure-password1!', role: 'DONOR', displayName: 'Person', adultContact: '9876543210', servicePoint: { lat: 12, lng: 77 } };
  assert.equal(registerSchema.safeParse({ ...input, policyAccepted: false }).success, false);
  assert.equal(registerSchema.safeParse({ ...input, policyAccepted: undefined }).success, false);
  const parsed = registerSchema.parse(input);
  assert.equal(parsed.email, 'person@example.org');
  assert.equal(registerSchema.safeParse({ ...input, role: 'ADMIN' }).success, false);
  const { password: _password, ...details } = input;
  assert.ok(_password);
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER'])
    assert.equal(signupCompletionSchema.safeParse({ ...details, role }).success, true);
  for (const role of ['ADMIN', 'UNKNOWN', undefined])
    assert.equal(signupCompletionSchema.safeParse({ ...details, role }).success, false);
  assert.equal(registerSchema.safeParse({ ...input, approval: 'APPROVED' }).success, false);
  assert.equal(password.safeParse('12345678').success, false);
  assert.equal(password.safeParse('Stronger-Password1!').success, true);
  assert.equal(password.safeParse('1234567').success, false);
  assert.equal(password.safeParse('😀'.repeat(20)).success, false);
});

test('invalid refresh attempts remain limited without exhausting login attempts', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const root = `http://127.0.0.1:${address.port}/api/v1/auth`;
  const headers = { Origin: env.FRONTEND_ORIGIN, 'Content-Type': 'application/json' };
  try {
    for (let attempt = 0; attempt < 21; attempt += 1) {
      const response = await fetch(`${root}/refresh`, { method: 'POST', headers, body: '{}' });
      assert.equal(response.status, attempt < 20 ? 401 : 429);
    }
    const login = await fetch(`${root}/login`, { method: 'POST', headers, body: '{}' });
    assert.equal(login.status, 400);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('access tokens pin signature, audience, issuer and expiry', () => {
  const token = signAccess('user-id', 'session-id');
  assert.deepEqual(verifyAccess(token), { userId: 'user-id', sessionId: 'session-id' });
  assert.throws(() => verifyAccess(token + 'x'));
  assert.throws(() => verifyAccess('invalid'));
  const expired = jwt.sign({}, process.env.JWT_SECRET!, { algorithm: 'HS256', subject: 'user-id', jwtid: 'session-id',
    issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, expiresIn: -1 });
  assert.throws(() => verifyAccess(expired));
  assert.notEqual(digest('refresh-a'), 'refresh-a');
  assert.notEqual(csrfFor('session-a', digest('refresh-a')), csrfFor('session-a', digest('refresh-b')));
});

test('ownership uses server principal and denies another owner', () => {
  const donor = { id: 'a', role: 'DONOR' as const, approval: 'APPROVED' as const, verified: true };
  assert.doesNotThrow(() => requireOwner(donor, 'a'));
  assert.throws(() => requireOwner(donor, 'b'));
});

test('origin validation accepts trusted Origin and trusted Referer only for GET fallback', () => {
  const request = (method: string, headers: Record<string, string>) => ({
    method,
    get: (name: string) => headers[name.toLowerCase()],
  }) as never;

  assert.equal(approvedOrigin(request('POST', { origin: env.FRONTEND_ORIGIN })), true);
  assert.equal(approvedOrigin(request('GET', { referer: `${env.FRONTEND_ORIGIN}/login` })), true);
  assert.equal(approvedOrigin(request('GET', { origin: 'https://evil.example', referer: `${env.FRONTEND_ORIGIN}/login` })), false);
  assert.equal(approvedOrigin(request('GET', { referer: 'https://evil.example/login' })), false);
  assert.equal(approvedOrigin(request('GET', {})), false);
  assert.equal(approvedOrigin(request('POST', { referer: `${env.FRONTEND_ORIGIN}/login` })), false);
});

test('HTTP rejects unauthorized access, invalid registration and excessive login attempts', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const anonymousBootstrap = await fetch(base + '/api/v1/auth/csrf', { headers: { Origin: env.FRONTEND_ORIGIN } });
    assert.equal(anonymousBootstrap.status, 204);
    assert.equal(await anonymousBootstrap.text(), '');
    const unauthenticated = await fetch(base + '/api/v1/me');
    assert.equal(unauthenticated.status, 401);
    const invalid = await fetch(base + '/api/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.FRONTEND_ORIGIN },
      body: JSON.stringify({ email: 'x@example.org', password: 'secure password', role: 'ADMIN', displayName: 'X', servicePoint: { lat: 0, lng: 0 } }) });
    assert.equal(invalid.status, 400);
    const sample = await fetch(base + '/api/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.FRONTEND_ORIGIN },
      body: JSON.stringify({ name: 'Test Donor', email: 'testdonor@example.com', password: 'DevOnly@12345', role: 'DONOR' }) });
    assert.equal(sample.status, 400);
    const sampleBody = await sample.json() as { details: Array<{ field: string; message: string }> };
    assert.deepEqual(new Set(sampleBody.details.map((issue) => issue.field)), new Set(['name', 'password', 'displayName', 'adultContact', 'servicePoint', 'policyAccepted']));
    assert.equal(JSON.stringify(sampleBody).includes('DevOnly@12345'), false);
    const validRegistration = { email: 'new@example.org', policyAccepted: true, role: 'DONOR', displayName: 'Adult', adultContact: '9876543210', servicePoint: { lat: 12, lng: 77 } };
    for (const [body, field] of [
      [{ ...validRegistration, email: 'invalid-email' }, 'email'],
      [{ ...validRegistration, password: 'unexpected' }, 'password'],
      [{ ...validRegistration, servicePoint: { lat: 91, lng: 77 } }, 'servicePoint.lat'],
      [{ ...validRegistration, role: 'UNKNOWN' }, 'role'],
      [{ email: 'new@example.org', password: 'secure password', role: 'DONOR' }, 'displayName'],
    ] as const) {
      const response = await fetch(base + '/api/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.FRONTEND_ORIGIN }, body: JSON.stringify(body) });
      assert.equal(response.status, 400);
      const result = await response.json() as { details: Array<{ field: string }> };
      assert.ok(result.details.some((issue) => issue.field === field));
    }
    const missingLogin = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.FRONTEND_ORIGIN }, body: '{}' });
    assert.equal(missingLogin.status, 400);
    const missingLoginBody = await missingLogin.json() as { details: Array<{ field: string }> };
    assert.deepEqual(new Set(missingLoginBody.details.map((issue) => issue.field)), new Set(['email', 'password']));
    const legacy = await fetch(base + '/api/auth/register', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'x@example.org', password: 'secure password', role: 'ADMIN', displayName: 'X', servicePoint: { lat: 0, lng: 0 } }) });
    assert.equal(legacy.status, 307);
    assert.equal(new URL(legacy.headers.get('location')!, base).pathname, '/api/v1/auth/register');
    const followed = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.FRONTEND_ORIGIN },
      body: JSON.stringify({ email: 'x@example.org', password: 'secure password', role: 'ADMIN', displayName: 'X', servicePoint: { lat: 0, lng: 0 } }) });
    assert.equal(followed.status, 400);
    const originRejected = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' });
    assert.equal(originRejected.status, 403);
    let last = 0;
    for (let i = 0; i < 21; i++) {
      const response = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.FRONTEND_ORIGIN }, body: '{}' });
      last = response.status;
    }
    assert.equal(last, 429);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
