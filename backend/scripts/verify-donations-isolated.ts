import 'dotenv/config';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import type { Principal } from '../src/auth/middleware.js';
import type { ImageProvider } from '../src/donations/photos.js';
import { checkAllocations } from './allocation-checks.js';

const allocationOnly = process.argv.includes('--allocation-only');
const deliveryOnly = process.argv.includes('--deliveries');
if (process.env[deliveryOnly ? 'PHASE7A_TEST_SCHEMA_APPROVED' : allocationOnly ? 'PHASE6B_TEST_SCHEMA_APPROVED' : 'PHASE6A_TEST_SCHEMA_APPROVED'] !== 'yes')
  throw new Error('Explicit isolated schema approval is required.');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
const target = new URL(process.env.DATABASE_URL);
const project = target.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1]
  ?? decodeURIComponent(target.username).split('.').at(-1);
if (project !== 'vywwmvcnctkjmctrzdxl') throw new Error('Verified development database required for isolated tests.');
const schema = `fg_donations_verify_${randomBytes(8).toString('hex')}`;
const admin = new pg.Client({ connectionString: target.toString(), connectionTimeoutMillis: 30000 });
let created = false;
let server: ReturnType<(typeof import('../src/app.js'))['app']['listen']> | undefined;
let disconnect: (() => Promise<void>) | undefined;
let stage = 'connection';
const checks: string[] = [];
type Donation = { id: string; status: string; version: number; quantity: string; preparedAt: string; pickupPoint?: { lat: number; lng: number }; pickupAddress?: string };

async function verify() {
  await admin.connect();
  stage = 'target and extensions';
  const identity = await admin.query<{ name: string; postgis: boolean; gist: boolean }>(`SELECT current_database() AS name,
    EXISTS(SELECT 1 FROM pg_extension WHERE extname='postgis') AS postgis,
    EXISTS(SELECT 1 FROM pg_extension WHERE extname='btree_gist') AS gist`);
  assert.equal(identity.rows[0]?.name, decodeURIComponent(target.pathname.slice(1)));
  assert.ok(identity.rows[0]?.postgis && identity.rows[0]?.gist);
  assert.match(schema, /^fg_donations_verify_[a-f0-9]{16}$/);
  await admin.query(`CREATE SCHEMA "${schema}"`); created = true;
  await admin.query(`SET search_path TO "${schema}", public, extensions`);
  assert.equal((await admin.query<{ name: string }>('SELECT current_schema() AS name')).rows[0]?.name, schema);
  stage = 'isolated migrations';
  const migrationRoot = join(process.cwd(), 'prisma', 'migrations');
  const directories = (await readdir(migrationRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const directory of directories) await admin.query(await readFile(join(migrationRoot, directory, 'migration.sql'), 'utf8'));
  const indexes = await admin.query<{ count: number }>(`SELECT count(*)::integer AS count FROM pg_indexes WHERE schemaname=$1 AND indexname IN
    ('profiles_service_point_gist','donations_pickup_point_gist','location_history_point_gist') AND indexdef LIKE '%USING gist%'`, [schema]);
  assert.equal(indexes.rows[0]?.count, 3); checks.push('all migrations and spatial GiST indexes in isolated schema');
  const scoped = new URL(target); scoped.searchParams.set('schema', schema);
  process.env.DATABASE_URL = scoped.toString(); process.env.NODE_ENV = 'test';
  if (deliveryOnly) process.env.DEVICE_ENVIRONMENT = 'SIMULATED';
  // Allow two waves of twenty simultaneous HTTP requests through the ten-connection remote pool.
  process.env.DATABASE_CONNECT_TIMEOUT_MS = '30000';
  process.env.JWT_SECRET = randomBytes(48).toString('base64url');
  const configured = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'].every((key) => !!process.env[key]);
  console.log(JSON.stringify({ liveCloudinaryCredentialsPresent: configured, outboundImages: 'test provider only; live Cloudinary not exercised' }));
  for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) delete process.env[key];
  const { app } = await import('../src/app.js');
  const { disconnectDatabase } = await import('../src/database/client.js'); disconnect = disconnectDatabase;
  const { signAccess } = await import('../src/auth/security.js');
  const { photoService, cleanupUnclaimedPhotos } = await import('../src/donations/photos.js');
  server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  async function http<T = Donation>(path: string, method = 'GET', body?: unknown, token?: string) {
    const response = await fetch(base + path, { method, headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const payload = response.status === 204 ? {} : await response.json() as { data?: T; code?: string; nextCursor?: string | null };
    return { status: response.status, ...payload };
  }
  async function account(role: Principal['role'], approval: Principal['approval'] = 'APPROVED', verified = true) {
    const id = randomUUID(); const sessionId = randomUUID();
    await admin.query(`INSERT INTO users(id,email,password_hash,role,approval,verified_at,policy_accepted_at) VALUES ($1,$2,'not-used-in-test',$3,$4,$5,now())`,
      [id, `${id}@example.invalid`, role, approval, verified ? new Date() : null]);
    await admin.query(`INSERT INTO profiles(user_id,display_name,adult_contact,service_point) VALUES($1,'Synthetic adult','Synthetic contact',ST_SetSRID(ST_MakePoint(77,12),4326)::geography)`, [id]);
    await admin.query(`INSERT INTO sessions(id,user_id,family_id,refresh_digest,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')`, [sessionId, id, randomUUID(), randomBytes(32).toString('hex')]);
    return { id, token: signAccess(id, sessionId), principal: { id, sessionId, role, approval, verified } };
  }
  if (process.argv.includes('--constraints')) {
    const { spawn } = await import('node:child_process');
    const child = spawn(process.execPath, ['--import', 'tsx', '--test', 'tests/postgres.test.ts'], {
      stdio: 'inherit', windowsHide: true, env: { ...process.env, TEST_DATABASE_URL: scoped.toString(),
        TEST_DATABASE_NAME: decodeURIComponent(target.pathname.slice(1)), TEST_DATABASE_SCHEMA: schema },
    });
    const [code] = await once(child, 'exit');
    assert.equal(code, 0);
    checks.push('PostgreSQL integrity integration executed in isolated migrated schema');
    return;
  }
  if (process.argv.includes('--benchmark')) {
    stage = 'isolated HTTP benchmark';
    const owner = await account('DONOR');
    const measure = async (path: string, method = 'GET', body?: unknown) => {
      const start = performance.now();
      const response = await http(path, method, body, owner.token);
      assert.equal(response.status, method === 'POST' ? 201 : 200);
      return Math.round(performance.now() - start);
    };
    const first = await measure('/notifications');
    const reads: number[] = [], writes: number[] = [];
    for (let i = 0; i < 20; i++) {
      reads.push(await measure('/notifications'));
      writes.push(await measure('/donations', 'POST', {
        category: 'RICE_BIRYANI', description: 'Isolated timing sample', quantity: '1', unit: 'SERVING',
        preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(),
        allergens: ['UNKNOWN'], storageHistory: 'Isolated fixture', pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Fixture',
      }));
    }
    const p95 = (samples: number[]) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1];
    console.log(JSON.stringify({ firstInboxMs: first, samples: reads.length, inboxP95Ms: p95(reads), publishP95Ms: p95(writes) }));
    return;
  }
  if (deliveryOnly) {
    stage = 'Phase 7A delivery commands';
    const { checkDeliveries } = await import('./delivery-checks.js');
    await checkDeliveries(base,admin,account,checks,process.argv.includes('--autonomous'));
    return;
  }
  if (allocationOnly) {
    stage = 'Phase 6B allocation';
    await checkAllocations(base,admin,account);
    checks.push('Phase 6B real PostgreSQL discovery, request and allocation races');
    return;
  }
  const a = await account('DONOR'); const b = await account('DONOR'); const recipient = await account('ORPHANAGE');
  const volunteer = await account('VOLUNTEER'); const pending = await account('DONOR', 'PENDING');
  const unverified = await account('DONOR', 'APPROVED', false); const suspended = await account('DONOR', 'SUSPENDED'); const administrator = await account('ADMIN');
  const input = { category: 'COOKED', description: 'Synthetic vegetable rice', quantity: '12', unit: 'SERVING',
    preparedAt: new Date(Date.now() - 60_000).toISOString(), useBy: new Date(Date.now() + 3600_000).toISOString(),
    allergens: ['UNKNOWN'], storageHistory: 'Synthetic declared storage', pickupPoint: { lat: 12.123, lng: 77.456 }, pickupAddress: 'Fictional adult pickup' };
  stage = 'access policies';
  for (const [token, expected] of [[undefined, 401], [pending.token, 201], [unverified.token, 201], [suspended.token, 401],
    [recipient.token, 403], [volunteer.token, 403], [administrator.token, 403]] as const)
    assert.equal((await http('/donations', 'POST', input, token)).status, expected);
  checks.push('public donor eligibility and anonymous, suspended and non-donor denial');
  stage = 'creation and persistence';
  const createdDonation = await http('/donations', 'POST', input, a.token);
  assert.equal(createdDonation.status, 201); const lot = createdDonation.data!;
  assert.equal(lot.status, 'AVAILABLE'); assert.equal(lot.version, 1); assert.equal(lot.quantity, '12');
  assert.deepEqual(lot.pickupPoint, input.pickupPoint);
  const persisted = await admin.query<{ donor_id: string; srid: number; lat: number; lng: number; quantity: string }>(`SELECT donor_id,ST_SRID(pickup_point::geometry) AS srid,
    ST_Y(pickup_point::geometry) AS lat,ST_X(pickup_point::geometry) AS lng,quantity::text FROM donations WHERE id=$1`, [lot.id]);
  assert.equal(persisted.rows[0]?.donor_id, a.id); assert.equal(persisted.rows[0]?.srid, 4326);
  assert.equal(persisted.rows[0]?.lng, input.pickupPoint.lng); assert.equal(persisted.rows[0]?.lat, input.pickupPoint.lat);
  assert.equal(persisted.rows[0]?.quantity, '12.000');
  checks.push('201 creation, database persistence and longitude-first SRID 4326 coordinates');
  stage = 'validation';
  for (const patch of [{ quantity: '-1' }, { quantity: '0' }, { quantity: '1.5' }, { unit: 'GRAM' },
    { preparedAt: new Date(Date.now() + 1000_000).toISOString() }, { useBy: input.preparedAt }, { allergens: [] },
    { pickupPoint: { lat: 95, lng: 180 } }, { status: 'DISTRIBUTED' }, { donorId: b.id }, { photoId: 'bad-id' }])
    assert.equal((await http('/donations', 'POST', { ...input, ...patch }, a.token)).status, 400);
  assert.equal((await http('/donations', 'POST', { ...input, useBy: new Date(Date.now() - 1000).toISOString() }, a.token)).code, 'EXPIRED');
  const weight = await http('/donations', 'POST', { ...input, unit: 'KG', quantity: '1.250', category: 'PRODUCE', preparedAt: new Date(Date.now() - 60_000).toISOString().replace('Z', '+00:00') }, a.token);
  assert.equal(weight.status, 201); assert.ok(weight.data!.preparedAt.endsWith('Z'));
  checks.push('invalid fields, quantities, units, times, mass assignment, coordinates; KG precision and UTC');
  stage = 'ownership and updates';
  for (const [method, suffix, body] of [['GET', '', undefined], ['PATCH', '', { expectedVersion: 1, quantity: '20' }],
    ['POST', '/cancel', { reason: 'Unauthorized' }], ['GET', '/history', undefined]] as const)
    assert.equal((await http(`/donations/${lot.id}${suffix}`, method, body, b.token)).status, 403);
  assert.equal((await http(`/donations/${randomUUID()}`, 'GET', undefined, a.token)).status, 404);
  assert.equal((await http(`/donations/${lot.id}`, 'PATCH', { expectedVersion: 9, quantity: '20' }, a.token)).code, 'VERSION_CONFLICT');
  const edited = await http(`/donations/${lot.id}`, 'PATCH', { expectedVersion: 1, quantity: '20', pickupPoint: { lat: -12, lng: -77 } }, a.token);
  assert.equal(edited.status, 200); assert.equal(edited.data?.version, 2); assert.deepEqual(edited.data?.pickupPoint, { lat: -12, lng: -77 });
  const race = await Promise.all([1, 2].map((i) => http(`/donations/${lot.id}`, 'PATCH', { expectedVersion: 2, description: `Concurrent edit ${i}` }, a.token)));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await http(`/donations/${weight.data!.id}`, 'PATCH', { expectedVersion: 1, unit: 'SERVING' }, a.token)).status, 400);
  assert.equal((await http(`/donations/${lot.id}`, 'PATCH', { expectedVersion: 3, preparedAt: new Date(Date.now() + 1000_000).toISOString() }, a.token)).status, 400);
  checks.push('cross-owner detail/update/cancel/history, missing IDs, version conflicts and concurrent edits');
  stage = 'pagination filters history and summary';
  assert.equal((await http('/donations', 'POST', input, b.token)).status, 201);
  const p1 = await http<Donation[]>('/donations?limit=1', 'GET', undefined, a.token); assert.equal(p1.data?.length, 1); assert.ok(p1.nextCursor);
  const p2 = await http<Donation[]>(`/donations?limit=1&cursor=${p1.nextCursor}`, 'GET', undefined, a.token);
  assert.equal(p2.data?.length, 1); assert.notEqual(p1.data![0]!.id, p2.data![0]!.id); assert.equal(p2.nextCursor, null);
  const filtered = await http<Donation[]>('/donations?category=PRODUCE&status=AVAILABLE', 'GET', undefined, a.token);
  const searched = await http<Donation[]>('/donations?search=produce', 'GET', undefined, a.token);
  assert.deepEqual(searched.data?.map((r) => r.id), [weight.data!.id]);
  assert.deepEqual(filtered.data?.map((r) => r.id), [weight.data!.id]); assert.equal('pickupPoint' in filtered.data![0]!, false);
  assert.equal((await http('/donations?limit=101', 'GET', undefined, a.token)).status, 400);
  assert.equal((await http('/donations?cursor=invalid', 'GET', undefined, a.token)).status, 400);
  const history = await http<Array<{ toState: string }>>(`/donations/${lot.id}/history?limit=1`, 'GET', undefined, a.token);
  assert.equal(history.data?.length, 1); assert.ok(history.nextCursor);
  const totals = await http<Array<{ unit: string; quantity: string; lots: number }>>('/donations/summary', 'GET', undefined, a.token);
  assert.equal(totals.data?.length, 2); assert.equal(totals.data?.find((r) => r.unit === 'SERVING')?.quantity, '20.000');
  assert.equal(totals.data?.find((r) => r.unit === 'KG')?.quantity, '1.250');
  checks.push('owner-scoped cursor pages, filters, redacted lists, paged history and per-unit posted summary');
  stage = 'microsecond pagination';
  const tiedTime = new Date().toISOString().replace(/Z$/, '123Z');
  for (let i = 0; i < 2; i++) {
    await admin.query(`INSERT INTO donations(donor_id,category,description,quantity,unit,allergens,storage_history,prepared_at,use_by,pickup_point,pickup_address,created_at)
      SELECT donor_id,category,description,quantity,unit,allergens,storage_history,prepared_at,use_by,pickup_point,pickup_address,$2::timestamptz FROM donations WHERE id=$1`, [lot.id, tiedTime]);
    await admin.query(`INSERT INTO audit_logs(actor_id,entity_type,entity_id,from_state,to_state,reason,request_id,timestamp)
      VALUES($1,'DONATION',$2,'AVAILABLE','AVAILABLE','Synthetic precision fixture',$3,$4::timestamptz)`, [a.id, lot.id, randomUUID(), tiedTime]);
  }
  const pagedIds: string[] = []; let pageCursor: string | null | undefined;
  do {
    const page: { status: number; data?: Donation[]; nextCursor?: string | null } =
      await http<Donation[]>(`/donations?limit=1${pageCursor ? `&cursor=${pageCursor}` : ''}`, 'GET', undefined, a.token);
    assert.equal(page.status, 200); pagedIds.push(...page.data!.map((row) => row.id)); pageCursor = page.nextCursor;
    assert.ok(pagedIds.length <= 4, 'Cursor must make progress.');
  } while (pageCursor);
  assert.equal(pagedIds.length, 4); assert.equal(new Set(pagedIds).size, 4);
  const eventIds: string[] = []; pageCursor = undefined;
  do {
    const page: { status: number; data?: Array<{ id: string }>; nextCursor?: string | null } =
      await http<Array<{ id: string }>>(`/donations/${lot.id}/history?limit=1${pageCursor ? `&cursor=${pageCursor}` : ''}`, 'GET', undefined, a.token);
    assert.equal(page.status, 200); eventIds.push(...page.data!.map((row) => row.id)); pageCursor = page.nextCursor;
    assert.ok(eventIds.length <= 5, 'History cursor must make progress.');
  } while (pageCursor);
  assert.equal(eventIds.length, 5); assert.equal(new Set(eventIds).size, 5);
  checks.push('donation and audit cursor pagination preserves tied PostgreSQL microseconds without gaps or duplicates');
  stage = 'photo provider and ownership';
  const assets = new Map<string, Buffer>(); const destroyed: string[] = [];
  const provider: ImageProvider = { async upload(key, buffer) { assets.set(key, buffer); }, async destroy(key) { destroyed.push(key); assets.delete(key); },
    async download(key) { const value = assets.get(key); assert.ok(value); return value; } };
  const photos = photoService(provider);
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#00ff00' } }).png().toBuffer();
  const photo = await photos.upload(a.principal, png, 'image/png');
  const photoRow = (await admin.query<{ donor_id: string; verified_type: string; size_bytes: number; private_asset_key: string }>('SELECT * FROM photos WHERE id=$1', [photo.id])).rows[0]!;
  assert.equal(photoRow.donor_id, a.id); assert.equal(photoRow.verified_type, 'image/png'); assert.ok(photoRow.size_bytes > 0);
  assert.ok(assets.has(photoRow.private_asset_key));
  await assert.rejects(photos.read(a.principal, photo.id), { status: 403 });
  assert.equal((await http('/donations', 'POST', { ...input, photoId: photo.id }, b.token)).status, 403);
  assert.equal((await http(`/donations/${lot.id}`, 'PATCH', { expectedVersion: 3, photoId: photo.id }, a.token)).status, 200);
  assert.ok((await photos.read(a.principal, photo.id)).buffer.length);
  await assert.rejects(photos.read(b.principal, photo.id), { status: 403 });
  await assert.rejects(photos.remove(a.principal, photo.id), { status: 409 });
  assert.equal((await http(`/photos/${photo.id}`, 'GET', undefined, b.token)).status, 403);
  assert.equal((await http(`/photos/${photo.id}`, 'GET', undefined, a.token)).status, 503);
  const temporary = await photos.upload(a.principal, png, 'image/png');
  await assert.rejects(photos.remove(b.principal, temporary.id), { status: 403 });
  await photos.remove(a.principal, temporary.id);
  assert.equal((await admin.query('SELECT id FROM photos WHERE id=$1', [temporary.id])).rowCount, 0);
  const stale = await photos.upload(a.principal, png, 'image/png');
  await admin.query(`UPDATE photos SET created_at=now()-interval '25 hours' WHERE id=$1`, [stale.id]);
  assert.equal(await cleanupUnclaimedPhotos(provider), 1); assert.ok(destroyed.length >= 2);
  const failed = photoService({ ...provider, async upload(key, buffer) { assets.set(key, buffer); throw new Error('Synthetic provider failure'); } });
  const beforeCount = assets.size;
  await assert.rejects(failed.upload(a.principal, png, 'image/png'), { status: 503 }); assert.equal(assets.size, beforeCount);
  const rejectedCommit = photoService({ ...provider, async upload(key, buffer) { assets.set(key, buffer); await admin.query(`UPDATE users SET approval='SUSPENDED' WHERE id=$1`, [a.id]); } });
  await assert.rejects(rejectedCommit.upload(a.principal, png, 'image/png'), { status: 403 }); assert.equal(assets.size, beforeCount);
  await admin.query(`UPDATE users SET approval='APPROVED' WHERE id=$1`, [a.id]);
  checks.push('image persistence, owned linking/access, linked retention, unclaimed cleanup and failed-upload compensation (stubbed outbound provider)');
  stage = 'multipart HTTP validation';
  async function multipart(files: Array<{ bytes: Buffer; mime: string; field?: string }>, extraField = false) {
    const form = new FormData();
    for (const file of files) form.append(file.field ?? 'image', new Blob([new Uint8Array(file.bytes)], { type: file.mime }), 'synthetic');
    if (extraField) form.append('donorId', b.id);
    return fetch(base + '/photos', { method: 'POST', headers: { Authorization: `Bearer ${a.token}` }, body: form });
  }
  assert.equal((await multipart([{ bytes: png, mime: 'image/png' }])).status, 503);
  assert.equal((await multipart([{ bytes: png, mime: 'image/jpeg' }])).status, 415);
  assert.equal((await multipart([{ bytes: Buffer.from('<svg/>'), mime: 'image/svg+xml' }])).status, 415);
  assert.equal((await multipart([{ bytes: png, mime: 'image/png' }, { bytes: png, mime: 'image/png' }])).status, 400);
  assert.equal((await multipart([{ bytes: png, mime: 'image/png' }], true)).status, 400);
  assert.equal((await multipart([{ bytes: Buffer.alloc(5 * 1024 * 1024 + 1), mime: 'image/png' }])).status, 413);
  checks.push('multipart MIME/signature, upload count, metadata fields, size and genuine missing-credentials 503');
  stage = 'cancellation and reservation resources';
  const reserved = await http('/donations', 'POST', input, a.token); const reservedId = reserved.data!.id;
  await admin.query(`INSERT INTO capacities(orphanage_id,unit,maximum,reserved) VALUES($1,'SERVING',100,12)`, [recipient.id]);
  const requestId = randomUUID(); const deliveryId = randomUUID(); const deviceId = randomUUID();
  await admin.query(`UPDATE donations SET status='RESERVED' WHERE id=$1`, [reservedId]);
  await admin.query(`INSERT INTO food_requests(id,donation_id,orphanage_id) VALUES($1,$2,$3)`, [requestId, reservedId, recipient.id]);
  await admin.query(`INSERT INTO deliveries(id,request_id,donation_id,orphanage_id,volunteer_id,status) VALUES($1,$2,$3,$4,$5,'ASSIGNED')`, [deliveryId, requestId, reservedId, recipient.id, volunteer.id]);
  await admin.query(`INSERT INTO iot_devices(id,code,mode,credential_ref,adc_max) VALUES($1,$2,'SIMULATED','synthetic-no-broker',1023)`, [deviceId, `SIM-${deviceId}`]);
  await admin.query(`INSERT INTO device_assignments(device_id,delivery_id,start_at) VALUES($1,$2,now())`, [deviceId, deliveryId]);
  await admin.query(`INSERT INTO receipt_challenges(delivery_id,orphanage_id,code_digest,expires_at) VALUES($1,$2,'synthetic-hash',now()+interval '1 hour')`, [deliveryId, recipient.id]);
  assert.equal((await http(`/donations/${reservedId}`, 'PATCH', { expectedVersion: 1, quantity: '10' }, a.token)).status, 409);
  const cancelled = await http(`/donations/${reservedId}/cancel`, 'POST', { reason: 'Synthetic withdrawal before pickup' }, a.token);
  assert.equal(cancelled.status, 200); assert.equal(cancelled.data?.status, 'CANCELLED');
  assert.equal((await admin.query<{ reserved: string }>('SELECT reserved::text FROM capacities WHERE orphanage_id=$1', [recipient.id])).rows[0]?.reserved, '0.000');
  assert.equal((await admin.query<{ status: string }>('SELECT status FROM deliveries WHERE id=$1', [deliveryId])).rows[0]?.status, 'CANCELLED');
  assert.equal((await admin.query<{ status: string }>('SELECT status FROM food_requests WHERE id=$1', [requestId])).rows[0]?.status, 'CANCELLED');
  assert.ok((await admin.query('SELECT end_at FROM device_assignments WHERE delivery_id=$1', [deliveryId])).rows[0]?.end_at);
  assert.ok((await admin.query('SELECT invalidated_at FROM receipt_challenges WHERE delivery_id=$1', [deliveryId])).rows[0]?.invalidated_at);
  assert.equal((await admin.query<{ count: number }>('SELECT count(*)::int AS count FROM notifications WHERE resource_id=$1', [deliveryId])).rows[0]?.count, 3);
  const terminal = await http(`/donations/${reservedId}`, 'GET', undefined, a.token); assert.equal(terminal.data?.pickupPoint, undefined); assert.equal(terminal.data?.pickupAddress, undefined);
  for (const status of ['IN_DELIVERY', 'DISTRIBUTED', 'REJECTED', 'CANCELLED', 'EXPIRED']) {
    await admin.query('UPDATE donations SET status=$1::"DonationStatus" WHERE id=$2', [status, weight.data!.id]);
    assert.equal((await http(`/donations/${weight.data!.id}/cancel`, 'POST', { reason: 'Must fail' }, a.token)).status, 409);
    assert.equal((await http(`/donations/${weight.data!.id}`, 'PATCH', { expectedVersion: 1, quantity: '2' }, a.token)).status, 409);
  }
  const availableCancel = await http(`/donations/${lot.id}/cancel`, 'POST', { reason: 'Synthetic available withdrawal' }, a.token);
  assert.equal(availableCancel.status, 200); assert.equal(availableCancel.data?.status, 'CANCELLED');
  checks.push('available/reserved withdrawal, capacity/pairing/challenge release, retained attempts, inbox, terminal redaction and state restrictions');
  stage = 'expiry and rollback';
  const expiring = await http('/donations', 'POST', input, a.token); const expiringId = expiring.data!.id;
  await admin.query(`UPDATE donations SET prepared_at=now()-interval '2 hours',use_by=now()-interval '1 hour' WHERE id=$1`, [expiringId]);
  const expiredPage = await http<Donation[]>('/donations?status=EXPIRED', 'GET', undefined, a.token);
  assert.ok(expiredPage.data?.some((row) => row.id === expiringId));
  assert.equal((await http(`/donations/${expiringId}`, 'PATCH', { expectedVersion: 1, useBy: input.useBy }, a.token)).code, 'EXPIRED');
  assert.equal((await admin.query<{ status: string }>('SELECT status FROM donations WHERE id=$1', [expiringId])).rows[0]?.status, 'EXPIRED');
  const rollbackLot = await http('/donations', 'POST', input, a.token); const rollbackId = rollbackLot.data!.id;
  const rollbackRequest = randomUUID();
  await admin.query(`UPDATE donations SET status='RESERVED' WHERE id=$1`, [rollbackId]);
  await admin.query(`INSERT INTO food_requests(id,donation_id,orphanage_id) VALUES($1,$2,$3)`, [rollbackRequest, rollbackId, recipient.id]);
  await admin.query(`INSERT INTO deliveries(request_id,donation_id,orphanage_id) VALUES($1,$2,$3)`, [rollbackRequest, rollbackId, recipient.id]);
  assert.equal((await http(`/donations/${rollbackId}/cancel`, 'POST', { reason: 'Insufficient reserved fixture must rollback' }, a.token)).status, 409);
  assert.equal((await admin.query<{ status: string }>('SELECT status FROM donations WHERE id=$1', [rollbackId])).rows[0]?.status, 'RESERVED');
  await admin.query(`UPDATE capacities SET reserved=12 WHERE orphanage_id=$1 AND unit='SERVING'`, [recipient.id]);
  await admin.query(`UPDATE donations SET prepared_at=now()-interval '2 hours',use_by=now()-interval '1 hour' WHERE id=$1`, [rollbackId]);
  assert.equal((await http(`/donations/${rollbackId}/cancel`, 'POST', { reason: 'Expired reservation must release resources' }, a.token)).code, 'EXPIRED');
  assert.equal((await admin.query<{ status: string }>('SELECT status FROM donations WHERE id=$1', [rollbackId])).rows[0]?.status, 'EXPIRED');
  assert.equal((await admin.query<{ status: string }>('SELECT status FROM deliveries WHERE request_id=$1', [rollbackRequest])).rows[0]?.status, 'CANCELLED');
  assert.equal((await admin.query<{ reserved: string }>('SELECT reserved::text FROM capacities WHERE orphanage_id=$1', [recipient.id])).rows[0]?.reserved, '0.000');
  checks.push('overdue reads/filters, command expiry persistence, reserved-expiry resource release and inconsistent-resource transaction rollback');
  stage = 'upload rate limit';
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const result = await multipart([{ bytes: png, mime: 'image/png' }]);
    if (result.status === 429) { assert.ok(result.headers.get('retry-after')); limited = true; break; }
  }
  assert.ok(limited); checks.push('per-account upload rate limit and Retry-After');
  console.log('Isolated donation integration checks passed.');
}
try { await verify(); } catch (error) {
  console.error(`Isolated donation integration failed at ${stage}; ${error instanceof assert.AssertionError ? error.message : 'provider/database details withheld'}`);
  process.exitCode = 1;
} finally {
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
  if (disconnect) await disconnect().catch(() => { process.exitCode = 1; });
  if (created) {
    // Only this invocation's validated, random schema is ever removed.
    try { await admin.query(`DROP SCHEMA "${schema}" CASCADE`); console.log('Isolated donation test schema removed.'); }
    catch { console.error(`Isolated schema cleanup failed: ${schema}`); process.exitCode = 1; }
  }
  await admin.end().catch(() => undefined);
  console.log(JSON.stringify({ checks }));
}
