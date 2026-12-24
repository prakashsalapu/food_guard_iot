import './isolated-test-preload.mjs';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { parseDatabaseEnvironment } from '../src/config/database-env.js';
import { nearbyProfilesQuery } from '../src/database/geography.js';

// This runner creates only its own random schema. It never modifies public.
// Run only after the operator explicitly confirms the configured host/database.
if (process.env.NODE_ENV !== 'development' || process.env.PHASE3_TEST_SCHEMA_APPROVED !== 'yes') {
  throw new Error('Isolated integration run requires development mode and explicit test-schema authorization.');
}
const { DATABASE_URL } = parseDatabaseEnvironment(process.env);
if (!DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
const target = new URL(DATABASE_URL);
if (/(^|[.-])(prod|production|live)([.-]|$)/i.test(`${target.hostname}.${target.pathname}`)) {
  throw new Error('Production-labelled target is not allowed.');
}
const schema = `fg_phase3_verify_${randomBytes(6).toString('hex')}`;
const isolatedUrl = new URL(DATABASE_URL);
isolatedUrl.searchParams.set('schema', schema);
isolatedUrl.searchParams.set('options', `-c search_path=${schema},public,extensions`);
const testUrl = isolatedUrl.toString();
const clientConfig = { connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 };
const admin = new pg.Client(clientConfig);
let created = false;
const results: Record<string, string> = {};

function runPrisma(args: string[], extraEnv: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const executable = join(process.cwd(), 'node_modules', 'prisma', 'build', 'index.js');
    const child = spawn(process.execPath, [executable, ...args], {
      cwd: process.cwd(), shell: false,
      env: { ...process.env, DATABASE_URL: testUrl, DIRECT_URL: testUrl, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    // Driver errors can contain credentials, so stderr is intentionally discarded.
    child.stderr.resume();
    child.on('error', () => reject(new Error('Prisma child process could not start.')));
    child.on('close', (code) => code === 0 ? resolve(stdout) : reject(new Error(`Prisma command exited ${code}.`)));
  });
}

function schemaClient() {
  const client = new pg.Client(clientConfig);
  return client;
}

async function connectScoped() {
  const client = schemaClient();
  await client.connect();
  await client.query(`SET search_path TO "${schema}", public, extensions`);
  const check = await client.query<{ current_schema: string }>('SELECT current_schema()');
  assert.equal(check.rows[0]?.current_schema, schema);
  return client;
}

async function expectCode(db: pg.Client, sql: string, values: unknown[], code: string) {
  await db.query('SAVEPOINT rejected');
  let actual = '';
  try { await db.query(sql, values); } catch (error) {
    actual = (error as { code?: string }).code ?? '';
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT rejected');
    await db.query('RELEASE SAVEPOINT rejected');
  }
  assert.equal(actual, code);
}

async function waitUntilBlocked(pid: number) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const observed = await admin.query<{ blocked: boolean }>(
      'SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked', [pid]);
    if (observed.rows[0]?.blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Concurrent operation did not overlap a held database lock.');
}

async function run() {
  await admin.connect();
  const dbIdentity = await admin.query<{ name: string }>('SELECT current_database() AS name');
  assert.equal(dbIdentity.rows[0]?.name, decodeURIComponent(target.pathname.slice(1)));
  results.connection = 'PASS';
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  const migrationOutput = await runPrisma(['migrate', 'deploy'], {});
  assert.match(migrationOutput, /migrations/i);
  const db = await connectScoped();
  try {
    const migrations = await db.query<{ migration_name: string }>(`
      SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
    const names = ['202611270000_extensions', '202611270001_initial', '202611270002_integrity',
      '20261127151255_init', '20261127160000_restore_spatial_indexes'];
    assert.ok(names.every((name) => migrations.rows.some((row) => row.migration_name === name)));
    results.migrations = 'PASS';
    const postgis = await db.query<{ enabled: boolean; metres: number; inside: boolean; outside: boolean }>(`
      SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='postgis') AS enabled,
        ST_Distance(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
                    ST_SetSRID(ST_MakePoint(0,1),4326)::geography) AS metres,
        ST_DWithin(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
                   ST_SetSRID(ST_MakePoint(0,1),4326)::geography,112000) AS inside,
        ST_DWithin(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
                   ST_SetSRID(ST_MakePoint(0,1),4326)::geography,110000) AS outside`);
    assert.ok(postgis.rows[0]?.enabled);
    assert.ok(postgis.rows[0].metres > 110000 && postgis.rows[0].metres < 111000);
    assert.equal(postgis.rows[0].inside, true);
    assert.equal(postgis.rows[0].outside, false);
    const indexes = await db.query<{ count: number }>(`
      SELECT count(*)::integer AS count FROM pg_indexes WHERE schemaname=$1
        AND indexname IN ('profiles_service_point_gist','donations_pickup_point_gist','location_history_point_gist')`, [schema]);
    assert.equal(indexes.rows[0]?.count, 3);
    results.postgis = 'PASS';
    results.geography = 'PASS';

    const userIds = Array.from({ length: 4 }, () => randomUUID());
    const [donor, recipient, volunteer, extraDonor] = userIds as [string, string, string, string];
    const donationIds = Array.from({ length: 3 }, () => randomUUID());
    const requestIds = Array.from({ length: 3 }, () => randomUUID());
    const deliveryIds = Array.from({ length: 3 }, () => randomUUID());
    const deviceIds = Array.from({ length: 2 }, () => randomUUID());
    await db.query('BEGIN');
    for (const [index, role] of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'DONOR'].entries()) {
      await db.query(`INSERT INTO users(id,email,password_hash,role,approval,verified_at)
        VALUES($1,$2,'fixture-only-hash',$3::"Role",'APPROVED',now())`,
      [userIds[index], `${userIds[index]}@example.invalid`, role]);
      await db.query(`INSERT INTO profiles(user_id,display_name,adult_contact,service_point,available)
        VALUES($1,'Synthetic adult','fictional contact',ST_SetSRID(ST_MakePoint(77,12),4326)::geography,true)`, [userIds[index]]);
    }
    await db.query(`INSERT INTO capacities(orphanage_id,unit,maximum,reserved) VALUES($1,'SERVING',100,0)`, [recipient]);
    for (let n = 0; n < 3; n++) {
      await db.query(`INSERT INTO donations(id,donor_id,category,description,quantity,unit,allergens,storage_history,
        prepared_at,use_by,pickup_point,pickup_address,status)
        VALUES($1,$2,'COOKED','Synthetic test lot',10,'SERVING',ARRAY['UNKNOWN'],'Synthetic history',
          now(),now()+interval '2 hours',ST_SetSRID(ST_MakePoint(77,12),4326)::geography,'Fictional place','RESERVED')`,
      [donationIds[n], n === 2 ? extraDonor : donor]);
      await db.query(`INSERT INTO food_requests(id,donation_id,orphanage_id) VALUES($1,$2,$3)`,
        [requestIds[n], donationIds[n], recipient]);
      await db.query(`INSERT INTO deliveries(id,request_id,donation_id,orphanage_id)
        VALUES($1,$2,$3,$4)`, [deliveryIds[n], requestIds[n], donationIds[n], recipient]);
    }
    for (const [n, device] of deviceIds.entries()) {
      await db.query(`INSERT INTO iot_devices(id,code,mode,credential_ref,adc_max)
        VALUES($1,$2,'SIMULATED','fixture-only-reference',1023)`, [device, `${schema}-${n}`]);
    }
    await db.query('COMMIT');

    await db.query('BEGIN');
    await expectCode(db, `INSERT INTO donations(donor_id,category,description,quantity,unit,allergens,storage_history,
      prepared_at,use_by,pickup_point,pickup_address) VALUES($1,'COOKED','bad',1,'SERVING',ARRAY['UNKNOWN'],'x',
      now(),now()+interval '1 hour',ST_SetSRID(ST_MakePoint(77,12),4326)::geography,'x')`, [randomUUID()], '23503');
    results.foreignKey = 'PASS';
    await expectCode(db, `INSERT INTO users(email,password_hash,role)
      VALUES($1,'fixture-only-hash','DONOR')`, [`${donor}@example.invalid`], '23505');
    results.duplicateEmail = 'PASS';
    // The current schema only references profiles/users and does not check role.
    // A successful insert here is a genuine failure of the requested role invariant.
    await db.query('SAVEPOINT role_probe');
    let wrongRoleRejected = false;
    try { await db.query(`INSERT INTO capacities(orphanage_id,unit,maximum,reserved)
      VALUES($1,'SERVING',10,0)`, [donor]); } catch { wrongRoleRejected = true; }
    await db.query('ROLLBACK TO SAVEPOINT role_probe');
    await db.query('RELEASE SAVEPOINT role_probe');
    results.roleRelationships = wrongRoleRejected ? 'PASS' : 'FAIL';
    await db.query('ROLLBACK');

    const c1 = await connectScoped(), c2 = await connectScoped();
    try {
      const pidResult = await c2.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const contenderPid = pidResult.rows[0]!.pid;
      await c1.query('BEGIN');
      await c2.query('BEGIN');
      await c1.query(`UPDATE deliveries SET volunteer_id=$1,status='ASSIGNED' WHERE id=$2`, [volunteer, deliveryIds[0]]);
      const race = c2.query(`UPDATE deliveries SET volunteer_id=$1,status='ASSIGNED' WHERE id=$2`, [volunteer, deliveryIds[1]])
        .then(() => 'COMMITTED', (error: { code?: string }) => error.code ?? 'UNKNOWN');
      await waitUntilBlocked(contenderPid);
      await c1.query('COMMIT');
      assert.equal(await race, '23505');
      await c2.query('ROLLBACK');
      results.concurrentDelivery = 'PASS';

      const assignment = randomUUID();
      await c1.query('BEGIN');
      await c2.query('BEGIN');
      await c1.query(`INSERT INTO device_assignments(id,device_id,delivery_id,start_at)
        VALUES($1,$2,$3,now()-interval '1 minute')`, [assignment, deviceIds[0], deliveryIds[0]]);
      const deviceRace = c2.query(`INSERT INTO device_assignments(device_id,delivery_id,start_at)
        VALUES($1,$2,now()-interval '30 seconds')`, [deviceIds[0], deliveryIds[1]])
        .then(() => 'COMMITTED', (error: { code?: string }) => error.code ?? 'UNKNOWN');
      await waitUntilBlocked(contenderPid);
      await c1.query('COMMIT');
      assert.ok(['23505', '23P01'].includes(await deviceRace));
      await c2.query('ROLLBACK');
      results.concurrentDevice = 'PASS';
      await c1.query('BEGIN');
      await expectCode(c1, `INSERT INTO device_assignments(device_id,delivery_id,start_at)
        VALUES($1,$2,now())`, [deviceIds[1], deliveryIds[0]], '23505');
      await c1.query('ROLLBACK');

      const boot = randomUUID();
      await c1.query('BEGIN');
      const reading = `INSERT INTO sensor_readings(assignment_id,device_id,boot_id,sequence,captured_at,
        temperature_c,humidity_pct,gas_resistance_ohm,pressure_hpa,mq2_raw,buzzer,quality)
        VALUES($1,$2,$3,0,now(),22,50,120000,1012,200,false,'COMPLETE')`;
      await c1.query(reading, [assignment, deviceIds[0], boot]);
      await expectCode(c1, reading, [assignment, deviceIds[0], boot], '23505');
      await c1.query('ROLLBACK');
      results.duplicateTelemetry = 'PASS';
    } finally {
      await c1.query('ROLLBACK').catch(() => undefined);
      await c2.query('ROLLBACK').catch(() => undefined);
      await c1.end();
      await c2.end();
    }
    const rollbackId = randomUUID();
    await db.query('BEGIN');
    await db.query(`INSERT INTO users(id,email,password_hash,role)
      VALUES($1,$2,'fixture-only-hash','DONOR')`, [rollbackId, `${rollbackId}@example.invalid`]);
    await db.query('ROLLBACK');
    const absent = await db.query<{ count: number }>('SELECT count(*)::integer AS count FROM users WHERE id=$1', [rollbackId]);
    assert.equal(absent.rows[0]?.count, 0);
    results.rollback = 'PASS';

    // Verify that Prisma's adapter and raw SQL both resolve to the isolated schema.
    const prisma = new PrismaClient({ adapter: new PrismaPg({
      connectionString: testUrl, options: `-c timezone=UTC -c search_path=${schema},public,extensions`,
    }, { schema }) });
    try {
      const current = await prisma.$queryRaw<Array<{ schema: string }>>`SELECT current_schema() AS schema`;
      assert.equal(current[0]?.schema, schema);
      const rows = await prisma.$queryRaw<Array<{ user_id: string; distance_m: number }>>(
        nearbyProfilesQuery({ point: { lat: 12, lng: 77 }, role: 'ORPHANAGE', unit: 'SERVING', quantity: '10' }));
      assert.ok(rows.some((row) => row.user_id === recipient && row.distance_m === 0));
      results.geography = 'PASS';
    } finally { await prisma.$disconnect(); }

    const seedEnv = {
      NODE_ENV: 'development', DEV_SEED_PASSWORD: 'synthetic-phase3-test-only-password',
      DEV_SEED_DATABASE_HOST: target.hostname,
      DEV_SEED_DATABASE_NAME: decodeURIComponent(target.pathname.slice(1)),
    };
    const first = await runPrisma(['db', 'seed'], seedEnv);
    const second = await runPrisma(['db', 'seed'], seedEnv);
    assert.match(first, /"state":"inserted"/);
    assert.match(second, /"state":"already seeded"/);
    const seeded = await db.query<{ count: number }>(`
      SELECT count(*)::integer AS count FROM users WHERE email LIKE '%.seed@foodguard.example.invalid'`);
    assert.equal(seeded.rows[0]?.count, 14);
    results.seedIdempotence = 'PASS';
  } finally { await db.end(); }
}

try {
  await run();
} catch (error) {
  // Do not print database driver errors; they may contain credentials.
  console.error('Isolated integration run stopped:', error instanceof Error &&
    /^(Prisma command exited|Seed|Isolated|Production)/.test(error.message) ? error.message : 'check failed');
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      console.log('Isolated test schema removed.');
    } catch {
      console.error(`Test schema cleanup failed for ${schema}; inspect it before retrying.`);
      process.exitCode = 1;
    }
  }
  await admin.end().catch(() => undefined);
  console.log(JSON.stringify(results));
}
