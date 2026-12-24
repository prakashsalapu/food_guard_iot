// Phase 4B test fixture only. Runs the unchanged API against its own disposable schema.
import './isolated-test-preload.mjs';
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
  const failedGroups: string[] = [];
  for (const group of [
    'registration, dashboard',
    'login, correct dashboard',
    'invalid login, protected',
    'profile update, password',
    'actual cookie CSRF',
    'multiple tabs serialize',
    'email verification and suspension',
    'Startup reliability: fresh mobile',
    'Startup reliability: independent simultaneous',
    'Startup reliability: slow bootstrap',
    'Startup reliability: logout network',
    'Startup reliability: refresh limits',
    'workspace mobile navigation',
    'admin user list',
    'phase5 responsive',
    'phase5 unavailable',
    'phase5 settings',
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
    if (code !== 0) failedGroups.push(group);
  }
  console.log(JSON.stringify({ authBrowserGroups: failedGroups.length ? 'FAIL' : 'PASS', failedGroups }));
  process.exit(failedGroups.length ? 1 : 0);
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
const project = target.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1]
  ?? decodeURIComponent(target.username).split('.').at(-1);
if (project !== 'vywwmvcnctkjmctrzdxl') throw new Error('Verified development database required.');
const schema = `fg_frontend_verify_${randomBytes(6).toString('hex')}`;
const scoped = new URL(configured);
scoped.searchParams.set('schema', schema);
scoped.searchParams.set(
  'options',
  `-c search_path=${schema},public,extensions`,
);
const adminConnection = {
  connectionString: configured,
  connectionTimeoutMillis: 30000,
};
const admin = new pg.Client(adminConnection);
admin.on('error', () => { console.error('Isolated browser fixture database connection interrupted.'); });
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
  const extensions = await admin.query<{ ready: boolean }>("SELECT count(*)=2 AS ready FROM pg_extension WHERE extname IN ('postgis','btree_gist')");
  assert.equal(extensions.rows[0]?.ready, true, 'Required extensions must already exist; tests do not modify shared schemas.');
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
  const manualSession = process.env.FG_MANUAL_SESSION === 'yes';
  const singleSession = process.env.FG_TEST_GREP?.includes('Single active session') ?? false;
  const password = manualSession ? process.env.FG_MANUAL_PASSWORD! : singleSession ? `A1!${randomBytes(24).toString('base64url')}` : randomBytes(24).toString('base64url');
  if (manualSession && (!password || password.length < 8)) throw new Error('Manual test password required.');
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
    const email = manualSession && ['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'].includes(label) ? process.env[`FG_MANUAL_${label}_EMAIL`]! : `${role.toLowerCase()}.${randomUUID()}@${singleSession ? 'gmail.com' : 'example.invalid'}`;
    if (!email) throw new Error('Manual test email required.');
    accounts[label] = email;
    await admin.query(
      `INSERT INTO "${schema}".users(id,email,password_hash,role,approval,verified_at,policy_accepted_at) VALUES ($1,$2,$3,$4,$5::"Approval",CASE WHEN $5::"Approval"='PENDING' THEN NULL ELSE now() END,now())`,
      [
        id,
        email,
        hash,
        role,
        label === 'PENDING' || label === 'SUSPENDED' ? label : 'APPROVED',
      ],
    );
    await admin.query(
      `INSERT INTO "${schema}".profiles(user_id,display_name,adult_contact,service_point) VALUES ($1,$2,'9000000000',ST_SetSRID(ST_MakePoint(77,12),4326)::geography)`,
      [id, `Synthetic ${role}`],
    );
    if (singleSession) await admin.query(`UPDATE "${schema}".users SET password_policy_version=1 WHERE id=$1`, [id]);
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
      "INSERT INTO risk_rules(category,version,parameters,demo,effective_at) VALUES ('RICE_BIRYANI','DEMO-1','{}',true,now())",
    );
  }
  const donorOverhaul = process.env.FG_TEST_GREP?.includes('Donor overhaul');
  if (manualSession || donorOverhaul || crossRole || process.env.FG_TEST_GREP?.includes('Phase 7B')) {
    await admin.query(
      "INSERT INTO capacities(orphanage_id,unit,maximum) SELECT id,'SERVING',100 FROM users WHERE email=$1",
      [accounts.ORPHANAGE],
    );
    await admin.query(
      "UPDATE profiles SET address='Synthetic recipient entrance' WHERE user_id=(SELECT id FROM users WHERE email=$1)",
      [accounts.ORPHANAGE],
    );
  }
  if (manualSession || donorOverhaul) {
    process.env.IOT_REQUIRED = 'false';
    process.env.SUPERVISED_DEMO = 'true';
    await admin.query("UPDATE profiles SET available=true,address=COALESCE(address,'Synthetic test kitchen')");
  }
  process.env.DATABASE_URL = scoped.toString();
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomBytes(48).toString('base64url');
  process.env.FRONTEND_ORIGIN = 'http://localhost:5184';
  process.env.CLOUDINARY_CLOUD_NAME = 'qa-fixture';
  process.env.CLOUDINARY_API_KEY = 'qa-fixture';
  process.env.CLOUDINARY_API_SECRET = 'qa-fixture';
  process.env.CLOUDINARY_ASSET_FOLDER = 'foodguard/development/e2e';
  const { app, logger } = await import('../src/app.js');
  // The isolated browser runner owns this media transport fixture. No external
  // provider account or application asset is written by a regression run.
  const assets = new Map<string, Buffer>();
  const { cloudinaryProvider } = await import('../src/donations/photos.js');
  cloudinaryProvider.upload = async (key, buffer) => { assets.set(key, buffer); };
  cloudinaryProvider.destroy = async key => { assets.delete(key); };
  cloudinaryProvider.download = async key => { const bytes = assets.get(key); if (!bytes) throw new Error('Fixture image missing'); return bytes; };
  logger.level = process.env.FG_PROFILE_DB === 'yes' ? 'info' : 'error';
  disconnect = (await import('../src/database/client.js')).disconnectDatabase;
  stage = 'API startup';
  fixturesReady = true;
  const express = (await import('express')).default;
  const fixtureApp = express();
  const fixtureProof = randomBytes(32).toString('base64url');
  fixtureApp.get('/__foodguard_test_guard', (req, res) => {
    if (req.get('X-FoodGuard-Test-Guard') !== fixtureProof) { res.sendStatus(404); return; }
    res.sendStatus(204);
  });
  if (process.env.FG_TEST_GREP?.includes('Autonomous monitored custody')) {
    const { authenticate, requireRole } = await import('../src/auth/middleware.js');
    const { getPrisma } = await import('../src/database/client.js');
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

  }
  fixtureApp.use(app);
  server = fixtureApp.listen(5084, '127.0.0.1');
  await once(server, 'listening');
  stopRealtime = (await import('../src/notifications/socket.js')).startRealtime(server);
  stage = 'real browser tests';
  await admin.end();
  setupClosed = true;
  const frontend = resolve('../frontend');
  if (manualSession) {
    console.log(JSON.stringify({manualSessionReady:true, frontend:'http://localhost:5184', schema, accounts:{DONOR:accounts.DONOR,ORPHANAGE:accounts.ORPHANAGE,VOLUNTEER:accounts.VOLUNTEER}, lifetimeMinutes:60}));
    await new Promise<void>(resolve => { const timer = setTimeout(resolve, 60 * 60 * 1000); process.once('SIGINT', () => { clearTimeout(timer); resolve(); }); process.once('SIGTERM', () => { clearTimeout(timer); resolve(); }); });
  } else {
  const child = spawn(
    process.execPath,
    [
      resolve(frontend, 'node_modules/@playwright/test/cli.js'),
      'test',
      ...(process.env.FG_LEGACY_BROWSER_TEST === 'yes' ? ['--config', 'tests/f3/playwright.config.ts'] : []),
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
        FG_ISOLATED_BROWSER: 'yes',
        FG_ISOLATED_SERVER_PROOF: fixtureProof,
        FG_TEST_DATABASE_URL: scoped.toString(),
        FG_TEST_ACCOUNTS: JSON.stringify(accounts),
        FG_TEST_PASSWORD: password,
        ADMIN_EMAIL: accounts.ADMIN,
        ADMIN_PASSWORD: password,
      },
    },
  );
  const [code] = await once(child, 'exit');
  if (code !== 0)
    throw new Error(
      'Browser verification failed; inspect the assertion output.',
    );
  if (singleSession) {
    const verify = new pg.Client(adminConnection);
    try {
      await verify.connect();
      const selected = ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'].filter(role => !process.env.FG_TEST_GREP?.includes('Single active session: ') || process.env.FG_TEST_GREP.includes(`Single active session: ${role}`));
      const rows = await verify.query<{ id: string; role: string; active: number }>(`SELECT u.id,u.role::text, count(s.id)::int AS active FROM "${schema}".users u LEFT JOIN "${schema}".sessions s ON s.user_id=u.id AND s.revoked_at IS NULL AND s.consumed_at IS NULL WHERE u.email=ANY($1::text[]) GROUP BY u.id,u.role`, [selected.map(role => accounts[role])]);
      assert.equal(rows.rowCount, selected.length);
      assert.ok(rows.rows.every(row => row.active === 1), 'Exactly one active database session must remain for each role.');
      for (const row of rows.rows) {
        await assert.rejects(verify.query(`INSERT INTO "${schema}".sessions(user_id,family_id,refresh_digest,expires_at) VALUES ($1,$2,$3,now()+interval '1 hour')`, [row.id, randomUUID(), randomBytes(32).toString('hex')]), (error: unknown) => (error as { code?: string }).code === '23505');
      }
    } finally { await verify.end(); }
  }
  console.log('PASS isolated real-browser verification.');
  }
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
            `foodguard/development/e2e/${photo.id}`,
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
      assert.equal((await cleanup.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0);
      console.log(JSON.stringify({ schema, cleanupVerified: true }));
    } finally {
      await cleanup.end();
    }
  }
}
