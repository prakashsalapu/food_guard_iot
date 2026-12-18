// Phase 4B test fixture only. Runs the unchanged API against its own disposable schema.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import bcrypt from 'bcrypt';
import pg from 'pg';

if (process.env.PHASE4B_TEST_SCHEMA_APPROVED !== 'yes')
  throw new Error(
    'Explicit isolated browser-test schema approval is required.',
  );
// Each group starts a fresh API process with its normal in-memory rate limiter.
// This keeps the suite within the real limits without disabling or changing them.
if (!process.env.FG_TEST_GREP) {
  for (const group of [
    'registration, pending',
    'login, correct dashboard',
    'invalid login, protected',
    'profile update, password',
    'actual cookie CSRF',
    'multiple tabs serialize',
    'account approval and suspension',
    'orphanage profile capacity',
  ]) {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', 'scripts/verify-frontend-auth.ts'],
      {
        cwd: process.cwd(),
        stdio: 'inherit',
        windowsHide: true,
        env: { ...process.env, FG_TEST_GREP: group },
      },
    );
    const [code] = await once(child, 'exit');
    if (code !== 0) process.exit(1);
  }
  console.log(
    'PASS all Phase 4B browser groups with unchanged API rate limits.',
  );
  process.exit(0);
}
const configured = process.env.DATABASE_URL;
if (!configured) throw new Error('DATABASE_URL is required.');
const target = new URL(configured);
if (
  /(^|[.-])(prod|production|live)([.-]|$)/i.test(
    `${target.hostname}.${target.pathname}`,
  )
)
  throw new Error('Production-labelled target is not allowed.');
const schema = `fg_frontend_verify_${randomBytes(6).toString('hex')}`;
const scoped = new URL(configured);
scoped.searchParams.set('schema', schema);
scoped.searchParams.set(
  'options',
  `-c search_path=${schema},public,extensions`,
);
const adminConnection = {
  connectionString: configured,
  connectionTimeoutMillis: 5000,
};
const admin = new pg.Client(adminConnection);
let setupClosed = false;
let created = false;
let fixturesReady = false;
let server:
  ReturnType<(typeof import('../src/app.js'))['app']['listen']> | undefined;
let disconnect: (() => Promise<void>) | undefined;
let stopRealtime: (() => Promise<void>) | undefined;
let stage = 'connect';
try {
  await admin.connect();
  const identity = await admin.query<{ name: string }>(
    'SELECT current_database() AS name',
  );
  assert.equal(
    identity.rows[0]?.name,
    decodeURIComponent(target.pathname.slice(1)),
  );
  stage = 'isolated schema migration';
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  console.log('Created isolated browser-test schema:', schema);
  await admin.query(`SET search_path TO "${schema}", public, extensions`);
  const current = await admin.query<{ name: string }>(
    'SELECT current_schema() AS name',
  );
  assert.equal(current.rows[0]?.name, schema);
  const migrations = resolve('prisma/migrations');
  for (const entry of (await readdir(migrations, { withFileTypes: true }))
    .filter((item) => item.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))) {
    await admin.query(
      await readFile(resolve(migrations, entry.name, 'migration.sql'), 'utf8'),
    );
  }
  stage = 'synthetic fixture';
  const password = randomBytes(24).toString('base64url');
  const hash = await bcrypt.hash(password, 12);
  const accounts: Record<string, string> = {};
  const crossRole = process.env.FG_TEST_GREP?.includes('Phase 7C');
  for (const label of [
    'ADMIN',
    'DONOR',
    'ORPHANAGE',
    'VOLUNTEER',
    ...(process.env.FG_TEST_GREP?.includes('Phase 7B')
      ? ['VOLUNTEER_RIVAL']
      : []),
    ...(crossRole ? ['DONOR_OUTSIDER'] : []),
    'PENDING',
    'SUSPENDED',
  ]) {
    const role =
      label === 'PENDING' || label === 'SUSPENDED' || label === 'DONOR_OUTSIDER'
        ? 'DONOR'
        : label === 'VOLUNTEER_RIVAL'
          ? 'VOLUNTEER'
          : label;
    const id = randomUUID();
    const email = `${role.toLowerCase()}.${randomUUID()}@example.invalid`;
    accounts[label] = email;
    await admin.query(
      `INSERT INTO "${schema}".users(id,email,password_hash,role,approval,verified_at,policy_accepted_at) VALUES ($1,$2,$3,$4,$5,now(),now())`,
      [
        id,
        email,
        hash,
        role,
        label === 'PENDING' || label === 'SUSPENDED' ? label : 'APPROVED',
      ],
    );
    await admin.query(
      `INSERT INTO "${schema}".profiles(user_id,display_name,adult_contact,service_point) VALUES ($1,$2,'Synthetic adult contact',ST_SetSRID(ST_MakePoint(77,12),4326)::geography)`,
      [id, `Synthetic ${role}`],
    );
  }
  if (process.env.FG_TEST_GREP?.includes('Autonomous monitored custody')) {
    process.env.IOT_REQUIRED = 'true';
    process.env.DEVICE_ENVIRONMENT = 'SIMULATED';
    await admin.query("UPDATE users SET approval='PENDING' WHERE role<>'ADMIN' AND approval='APPROVED'");
    await admin.query("INSERT INTO capacities(orphanage_id,unit,maximum) SELECT id,'SERVING',20 FROM users WHERE email=$1", [accounts.ORPHANAGE]);
    await admin.query("INSERT INTO risk_rules(category,version,parameters,demo,effective_at) VALUES ('RICE_BIRYANI','DEMO-1','{}',true,now())");
    await admin.query("INSERT INTO iot_devices(code,mode,credential_ref,adc_max) VALUES ('BROWSER-DEVICE','SIMULATED','fixture/isolated',4095)");
  }
  if (process.env.FG_TEST_GREP?.includes('Realtime workflow')) {
    // Match newly registered approved public accounts without pretending email is verified.
    await admin.query("UPDATE users SET verified_at=NULL WHERE role<>'ADMIN'");
  }
  if (crossRole || process.env.FG_TEST_GREP?.includes('Phase 7B')) {
    process.env.DEVICE_ENVIRONMENT = 'SIMULATED';
    await admin.query(
      "INSERT INTO risk_rules(category,version,parameters,demo,effective_at) VALUES ('COOKED','DEMO-1','{}',true,now())",
    );
  }
  if (crossRole || process.env.FG_TEST_GREP?.includes('Phase 7B')) {
    await admin.query(
      "INSERT INTO capacities(orphanage_id,unit,maximum) SELECT id,'SERVING',100 FROM users WHERE email=$1",
      [accounts.ORPHANAGE],
    );
    await admin.query(
      "UPDATE profiles SET address='Synthetic recipient entrance' WHERE user_id=(SELECT id FROM users WHERE email=$1)",
      [accounts.ORPHANAGE],
    );
  }
  process.env.DATABASE_URL = scoped.toString();
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomBytes(48).toString('base64url');
  process.env.FRONTEND_ORIGIN = 'http://localhost:5184';
  const { app, logger } = await import('../src/app.js');
  logger.level = process.env.FG_PROFILE_DB === 'yes' ? 'info' : 'error';
  disconnect = (await import('../src/database/client.js')).disconnectDatabase;
  stage = 'API startup';
  fixturesReady = true;
  const express = (await import('express')).default;
  const fixtureApp = express();
  if (process.env.FG_TEST_GREP?.includes('Autonomous monitored custody')) {
    const { authenticate, requireRole } = await import('../src/auth/middleware.js');
    const { getPrisma } = await import('../src/database/client.js');
    const { receiptMail } = await import('../src/deliveries/receipts.js');
    const codes = new Map<string, string>();
    receiptMail.send = async (email, otp) => { codes.set(email, otp); };
    fixtureApp.use((await import('cors')).default({ origin: process.env.FRONTEND_ORIGIN, credentials: true }));
    fixtureApp.use(express.json());
    fixtureApp.get('/api/v1/__fixture/time', authenticate, async (_req, res) => {
      const [row] = await getPrisma().$queryRaw<Array<{ capturedAt: Date }>>`SELECT clock_timestamp() AS "capturedAt"`;
      res.json({ capturedAt: row!.capturedAt.toISOString() });
    });
    fixtureApp.post('/api/v1/__fixture/reading', authenticate, requireRole('VOLUNTEER'), async (_req, res) => {
      const actor = res.locals.principal!.id;
      const count = await getPrisma().$executeRaw`INSERT INTO sensor_readings(assignment_id,device_id,boot_id,sequence,captured_at,temperature_c,humidity_pct,gas_resistance_ohm,pressure_hpa,mq2_raw,buzzer,quality,evaluated_rule_id)
        SELECT a.id,a.device_id,gen_random_uuid(),1,clock_timestamp(),20,40,1000,1000,2,false,'COMPLETE',j.rule_id
        FROM deliveries j JOIN device_assignments a ON a.delivery_id=j.id AND a.end_at IS NULL
        WHERE j.volunteer_id=${actor}::uuid AND j.status IN ('PICKED_UP','IN_TRANSIT')`;
      res.json({ count });
    });
    fixtureApp.get('/api/v1/__fixture/otp', authenticate, requireRole('ORPHANAGE'), async (_req, res) => {
      const user = await getPrisma().user.findUniqueOrThrow({ where: { id: res.locals.principal!.id }, select: { email: true } });
      res.json({ otp: codes.get(user.email) });
    });
  }
  fixtureApp.use(app);
  server = fixtureApp.listen(5084, '127.0.0.1');
  await once(server, 'listening');
  stopRealtime = (await import('../src/notifications/socket.js')).startRealtime(server);
  stage = 'real browser tests';
  await admin.end();
  setupClosed = true;
  const frontend = resolve('../frontend');
  const child = spawn(
    process.execPath,
    [
      resolve(frontend, 'node_modules/@playwright/test/cli.js'),
      'test',
      '--grep',
      process.env.FG_TEST_GREP,
    ],
    {
      cwd: frontend,
      stdio: 'inherit',
      windowsHide: true,
      env: {
        ...process.env,
        FG_BROWSER_TEST: 'yes',
        FG_TEST_ACCOUNTS: JSON.stringify(accounts),
        FG_TEST_PASSWORD: password,
      },
    },
  );
  const [code] = await once(child, 'exit');
  if (code !== 0)
    throw new Error(
      'Browser verification failed; inspect the assertion output.',
    );
  console.log('PASS isolated real-browser verification.');
} catch {
  console.error(
    `FAIL browser verification stage: ${stage}. No credentials or database error payloads are logged.`,
  );
  process.exitCode = 1;
} finally {
  if (stopRealtime) await stopRealtime();
  if (server?.listening)
    await new Promise<void>((resolveClose, reject) =>
      server!.close((error) => (error ? reject(error) : resolveClose())),
    );
  if (disconnect) await disconnect();
  if (!setupClosed) await admin.end();
  if (created) {
    // The name is generated internally, never supplied by an environment variable or user input.
    assert.match(schema, /^fg_frontend_verify_[a-f0-9]{12}$/);
    const cleanup = new pg.Client(adminConnection);
    await cleanup.connect();
    try {
      if (fixturesReady && process.env.FG_TEST_GREP?.includes('Phase 6C')) {
        const photos = await cleanup.query<{
          id: string;
          private_asset_key: string;
        }>(`SELECT id, private_asset_key FROM "${schema}".photos`);
        for (const photo of photos.rows) {
          assert.equal(
            photo.private_asset_key,
            `foodguard/donations/${photo.id}`,
          );
          try {
            const { cloudinaryProvider } =
              await import('../src/donations/photos.js');
            await cloudinaryProvider.destroy(photo.private_asset_key);
          } catch {
            console.error(
              'Test image cleanup required:',
              photo.private_asset_key,
            );
            process.exitCode = 1;
          }
        }
      }
      await cleanup.query(`DROP SCHEMA "${schema}" CASCADE`);
      console.log('Removed isolated browser-test schema:', schema);
    } finally {
      await cleanup.end();
    }
  }
}
