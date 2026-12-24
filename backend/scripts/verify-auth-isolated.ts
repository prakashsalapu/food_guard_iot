import './isolated-test-preload.mjs';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { googleAuthChecks } from './google-auth-checks.js';
import { testAudience } from '../tests/google-fixture.js';

if (process.env.PHASE4_TEST_SCHEMA_APPROVED !== 'yes') throw new Error('Explicit isolated auth test approval is required.');
const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) throw new Error('DATABASE_URL is required.');
const target = new URL(baseUrl);
const project = target.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1]
  ?? decodeURIComponent(target.username).split('.').at(-1);
if (project !== 'vywwmvcnctkjmctrzdxl') throw new Error('Verified development database required for isolated tests.');
const schema = `fg_auth_verify_${randomBytes(6).toString('hex')}`;
const scopedUrl = new URL(baseUrl);
scopedUrl.searchParams.set('schema', schema);
scopedUrl.searchParams.set('options', `-c search_path=${schema},public,extensions`);
const isolatedUrl = scopedUrl.toString();
const admin = new pg.Client({ connectionString: baseUrl, connectionTimeoutMillis: 30000 });
admin.on('error', () => { console.error('Isolated authentication database connection interrupted.'); });
let created = false;
let server: ReturnType<(typeof import('../src/app.js'))['app']['listen']> | undefined;
const results: string[] = [];
let stage = 'connection';

async function migrate(): Promise<void> {
  await admin.query(`SET search_path TO "${schema}", public, extensions`);
  const current = await admin.query<{ schema: string }>('SELECT current_schema() AS schema');
  assert.equal(current.rows[0]?.schema, schema);
  const root = join(process.cwd(), 'prisma', 'migrations');
  const directories = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const directory of directories) {
    const sql = await readFile(join(root, directory, 'migration.sql'), 'utf8');
    try { await admin.query(sql); }
    catch { throw new Error(`Isolated migration ${directory} failed.`); }
  }
}

async function run() {
  await admin.connect();
  stage = 'identity';
  const identity = await admin.query<{ name: string; postgis: boolean; gist: boolean }>(`SELECT current_database() AS name,
    EXISTS(SELECT 1 FROM pg_extension WHERE extname='postgis') AS postgis,
    EXISTS(SELECT 1 FROM pg_extension WHERE extname='btree_gist') AS gist`);
  assert.equal(identity.rows[0]?.name, decodeURIComponent(target.pathname.slice(1)));
  assert.equal(identity.rows[0]?.postgis, true);
  assert.equal(identity.rows[0]?.gist, true);
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  stage = 'migration';
  await migrate();
  stage = 'startup';
  process.env.DATABASE_URL = isolatedUrl;
  process.env.NODE_ENV = 'test';
  process.env.GOOGLE_CLIENT_ID = testAudience;
  process.env.JWT_SECRET = 'isolated-test-secret-with-at-least-thirty-two-characters';
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
  const { app } = await import('../src/app.js');
  const { disconnectDatabase } = await import('../src/database/client.js');
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const root = `http://127.0.0.1:${address.port}`;
  const base = `${root}/api/v1`;
  const origin = process.env.FRONTEND_ORIGIN;
  const http = async (path: string, method = 'GET', body?: unknown, token?: string, cookie?: string, csrf?: string) => {
    const response = await fetch((path.startsWith('/api/') ? root : base) + path, { method, headers: {
      Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const payload = response.status === 204 ? null : await response.json() as { data?: Record<string, unknown>; code?: string };
    return { response, payload, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  const accounts = ['DONOR', 'ORPHANAGE', 'VOLUNTEER'] as const;
  stage = 'registration';
  const emails = accounts.map((role) => `${role.toLowerCase()}.${randomUUID()}@example.invalid`);
  const password = 'isolated-test-password';
  const incomplete = await http('/api/auth/register', 'POST', { name: 'Test Donor', email: `invalid.${randomUUID()}@example.invalid`, password, role: 'DONOR' });
  assert.equal(incomplete.response.status, 400);
  for (const [i, role] of accounts.entries()) {
    const result = await http(i === 0 ? '/api/auth/register' : '/auth/register', 'POST', { email: emails[i]!.toUpperCase(), password, role,
      displayName: `${role} Test`, adultContact: '9000000000', policyAccepted: true, servicePoint: { lat: 12, lng: 77 } });
    assert.equal(result.response.status, 201);
  }
  results.push('three public registrations');
  assert.equal((await http('/auth/register', 'POST', { email: emails[0], password, role: 'DONOR', displayName: 'Duplicate', adultContact: '9000000000', policyAccepted: true, servicePoint: { lat: 12, lng: 77 } })).response.status, 202);
  const users = await admin.query<{ id: string; role: string; password_hash: string }>(`SELECT id,role,password_hash FROM "${schema}".users WHERE email = ANY($1)`, [emails]);
  assert.equal(users.rows.length, 3);
  const allUsers = await admin.query<{ count: number }>(`SELECT count(*)::integer AS count FROM "${schema}".users`);
  assert.equal(allUsers.rows[0]?.count, 3);
  const profiles = await admin.query<{ count: number }>(`SELECT count(*)::integer AS count FROM "${schema}".profiles WHERE user_id = ANY($1::uuid[])`, [users.rows.map((user) => user.id)]);
  assert.equal(profiles.rows[0]?.count, 3);
  for (const user of users.rows) { assert.notEqual(user.password_hash, password); assert.equal(await bcrypt.compare(password, user.password_hash), true); }
  results.push('duplicate, atomic profiles, bcrypt hashes');
  if (process.argv.includes('--google')) {
    stage = 'Google HTTP and database checks';
    await googleAuthChecks(base, origin, admin, emails[2]!, password);
    results.push('Google browser binding, verified onboarding, approval, role and required-field checks, racing registrations, session rotation/logout, ownership proof, stable subject, suspension, expiry and replay');
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    await disconnectDatabase();
    return;
  }
  const failed = await http('/auth/login', 'POST', { email: emails[0], password: 'wrong-password' });
  stage = 'login';
  assert.equal(failed.response.status, 401);
  const nonexistent = await http('/auth/login', 'POST', { email: `${randomUUID()}@example.invalid`, password });
  assert.equal(nonexistent.response.status, 401);
  assert.equal(nonexistent.payload?.code, failed.payload?.code);
  const signedIn = await http('/auth/login', 'POST', { email: emails[0], password });
  assert.equal(signedIn.response.status, 200);
  const data = signedIn.payload!.data!;
  const access = data.accessToken as string;
  const csrf = data.csrfToken as string;
  const cookie = signedIn.cookie!;
  assert.ok(cookie.startsWith('fg_refresh='));
  assert.match(signedIn.response.headers.get('set-cookie') ?? '', /HttpOnly/i);
  assert.match(signedIn.response.headers.get('set-cookie') ?? '', /SameSite=Lax/i);
  assert.equal(JSON.stringify(signedIn.payload).includes('password_hash'), false);
  assert.equal(JSON.stringify(signedIn.payload).includes('refresh_digest'), false);
  const claims = jwt.decode(access) as jwt.JwtPayload;
  assert.equal(claims.exp! - claims.iat!, 900);
  const persisted = await admin.query<{ refresh_digest: string }>(`SELECT refresh_digest FROM "${schema}".sessions WHERE id=$1`, [claims.jti]);
  assert.match(persisted.rows[0]!.refresh_digest, /^[a-f0-9]{64}$/);
  assert.notEqual(persisted.rows[0]!.refresh_digest, cookie.slice('fg_refresh='.length));
  assert.equal((await http('/me', 'GET', undefined, access)).response.status, 200);
  assert.equal((await http('/me', 'GET', undefined, access + 'x')).response.status, 401);
  const expired = jwt.sign({}, process.env.JWT_SECRET!, { algorithm: 'HS256', subject: users.rows[0]!.id, jwtid: randomUUID(),
    issuer: 'foodguard', audience: 'foodguard-api', expiresIn: -1 });
  assert.equal((await http('/me', 'GET', undefined, expired)).response.status, 401);
  results.push('login, invalid and expired access');
  assert.equal((await http('/auth/refresh', 'POST', undefined, undefined, cookie)).response.status, 403);
  stage = 'refresh';
  const rotated = await http('/auth/refresh', 'POST', undefined, undefined, cookie, csrf);
  assert.equal(rotated.response.status, 200);
  assert.notEqual(rotated.cookie, cookie);
  const replay = await http('/auth/refresh', 'POST', undefined, undefined, cookie, csrf);
  assert.equal(replay.response.status, 401);
  assert.equal((await http('/auth/refresh', 'POST', undefined, undefined, rotated.cookie, rotated.payload!.data!.csrfToken as string)).response.status, 401);
  results.push('CSRF, rotation and replay family revocation');
  const again = await http('/auth/login', 'POST', { email: emails[0], password });
  stage = 'logout';
  assert.equal((await http('/auth/logout', 'POST', undefined, undefined, again.cookie, again.payload!.data!.csrfToken as string)).response.status, 204);
  assert.equal((await http('/me', 'GET', undefined, again.payload!.data!.accessToken as string)).response.status, 401);
  results.push('logout and session revocation');
  const donorId = users.rows.find((u) => u.role === 'DONOR')!.id;
  stage = 'authorization';
  await admin.query(`UPDATE "${schema}".users SET approval='APPROVED',verified_at=now() WHERE id=$1`, [donorId]);
  const donorLogin = await http('/auth/login', 'POST', { email: emails[0], password });
  const donorAccess = donorLogin.payload!.data!.accessToken as string;
  assert.equal((await http('/admin/users', 'GET', undefined, donorAccess)).response.status, 403);
  assert.equal((await http('/me/profile', 'PATCH', { role: 'ADMIN' }, donorAccess)).response.status, 400);
  assert.equal((await http('/me/profile', 'GET', undefined, donorAccess)).response.status, 200);
  const changedProfile = await http('/me/profile', 'PATCH', { displayName: 'Updated donor' }, donorAccess);
  assert.equal(changedProfile.response.status, 200);
  assert.equal(changedProfile.payload!.data!.displayName, 'Updated donor');
  // A real approval transition is required to test session revocation; new
  // public registrations are already approved by the existing implementation.
  await admin.query(`UPDATE "${schema}".users SET approval='PENDING',verified_at=now() WHERE role='ORPHANAGE' AND email=$1`,[emails[1]]);
  const orphanLogin = await http('/auth/login', 'POST', { email: emails[1], password });
  assert.equal(orphanLogin.response.status, 200);
  const orphanAccess = orphanLogin.payload!.data!.accessToken as string;
  assert.equal((await http('/admin/users', 'GET', undefined, orphanAccess)).response.status, 403);
  const orphanProfile = await http('/me/profile', 'PATCH', { capacities: [{ unit: 'SERVING', maximum: '100' }] }, orphanAccess);
  assert.equal(orphanProfile.response.status, 200);
  const orphanCapacity = await admin.query<{ maximum: string }>(`SELECT maximum::text FROM "${schema}".capacities WHERE orphanage_id=$1 AND unit='SERVING'`, [users.rows.find((u) => u.role === 'ORPHANAGE')!.id]);
  assert.equal(orphanCapacity.rows[0]?.maximum, '100.000');
  const orphanSessions = await http('/me/sessions', 'GET', undefined, orphanAccess);
  const orphanSessionId = (orphanSessions.payload!.data as unknown as Array<{ id: string }>)[0]!.id;
  assert.equal((await http(`/me/sessions/${orphanSessionId}`, 'DELETE', undefined, donorAccess)).response.status, 404);
  const volunteerLogin = await http('/auth/login', 'POST', { email: emails[2], password });
  assert.equal(volunteerLogin.response.status, 200);
  const volunteerAccess = volunteerLogin.payload!.data!.accessToken as string;
  const volunteerProfile = await http('/me/profile', 'PATCH', { available: true }, volunteerAccess);
  assert.equal(volunteerProfile.response.status, 200);
  assert.equal(volunteerProfile.payload!.data!.available, true);
  const volunteerSessions = await http('/me/sessions', 'GET', undefined, volunteerAccess);
  const volunteerSessionId = (jwt.decode(volunteerAccess) as jwt.JwtPayload).jti!;
  assert.ok((volunteerSessions.payload!.data as unknown as Array<{ id: string }>).some(session => session.id === volunteerSessionId));
  assert.equal((await http(`/me/sessions/${volunteerSessionId}`, 'DELETE', undefined, volunteerAccess)).response.status, 204);
  assert.equal((await http('/me', 'GET', undefined, volunteerAccess)).response.status, 401);
  const adminEmail = `admin.${randomUUID()}@example.invalid`;
  const adminHash = await bcrypt.hash(password, 12);
  const adminRow = await admin.query<{ id: string }>(`INSERT INTO "${schema}".users(email,password_hash,role,approval,verified_at)
    VALUES($1,$2,'ADMIN','APPROVED',now()) RETURNING id`, [adminEmail, adminHash]);
  await admin.query(`INSERT INTO "${schema}".profiles(user_id,display_name,adult_contact,service_point)
    VALUES($1,'Synthetic admin','9000000000',ST_SetSRID(ST_MakePoint(77,12),4326)::geography)`, [adminRow.rows[0]!.id]);
  const adminLogin = await http('/auth/login', 'POST', { email: adminEmail, password });
  assert.equal(adminLogin.response.status, 200);
  const adminAccess = adminLogin.payload!.data!.accessToken as string;
  assert.equal((await http('/admin/users', 'GET', undefined, adminAccess)).response.status, 200);
  const orphanId = users.rows.find((u) => u.role === 'ORPHANAGE')!.id;
  assert.equal((await http(`/admin/users/${orphanId}`, 'PATCH', { approval: 'APPROVED', reason: 'Synthetic test approval' }, adminAccess)).response.status, 200);
  assert.equal((await http('/me', 'GET', undefined, orphanAccess)).response.status, 401);
  results.push('profile, ownership and admin approval revocation');
  assert.equal((await http('/me/change-password', 'POST', { currentPassword: 'wrong', newPassword: 'new isolated test password' }, donorAccess)).response.status, 401);
  assert.equal((await http('/me/change-password', 'POST', { currentPassword: password, newPassword: 'new isolated test password' }, donorAccess)).response.status, 204);
  assert.equal((await http('/me', 'GET', undefined, donorAccess)).response.status, 401);
  results.push('password change and session revocation');
  await admin.query(`UPDATE "${schema}".users SET approval='SUSPENDED' WHERE id=$1`, [donorId]);
  const suspended = await http('/auth/login', 'POST', { email: emails[0], password: 'new isolated test password' });
  assert.equal(suspended.response.status, 401);
  assert.equal((await http('/me', 'GET', undefined, donorAccess)).response.status, 401);
  results.push('role, mass assignment and suspension');
  for (let i = 0; i < 25; i++) {
    stage = 'rate limit';
    const response = await http('/auth/login', 'POST', { email: `${randomUUID()}@example.invalid`, password: 'invalid' });
    if (response.response.status === 429) { results.push('rate limit'); break; }
  }
  assert.ok(results.includes('rate limit'));
  await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
  await disconnectDatabase();
}

try { await run(); }
catch (error) { console.error(`Isolated authentication integration failed at ${stage}; ${error instanceof Error && error.message.startsWith('Isolated migration ') ? error.message : 'database details withheld.'}`); process.exitCode = 1; }
finally {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  if (created) {
    try { await admin.query(`DROP SCHEMA "${schema}" CASCADE`); assert.equal((await admin.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0); console.log(JSON.stringify({schema,cleanupVerified:true})); }
    catch { console.error(`Isolated schema cleanup failed: ${schema}`); process.exitCode = 1; }
  }
  await admin.end().catch(() => undefined);
  console.log(JSON.stringify({ checks: results }));
}
