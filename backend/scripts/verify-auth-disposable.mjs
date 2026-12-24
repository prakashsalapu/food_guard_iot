/* global process, URL, console */
import './isolated-test-preload.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

if (process.env.PHASE4_TEST_SCHEMA_APPROVED !== 'yes') throw new Error('Disposable database test approval required.');
const base = new URL(process.env.DATABASE_URL);
const project = base.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1] ?? decodeURIComponent(base.username).split('.').at(-1);
if (project !== 'vywwmvcnctkjmctrzdxl') throw new Error('Verified development project required.');
const name = `fg_disposable_${randomBytes(6).toString('hex')}`;
const admin = new pg.Client({ connectionString: base.toString(), connectionTimeoutMillis: 30000 });
let created = false;
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  const target = new URL(base);
  target.pathname = `/${name}`;
  const probe = new pg.Client({ connectionString: target.toString(), connectionTimeoutMillis: 30000 });
  try {
    await probe.connect();
    const identity = await probe.query('SELECT current_database() AS name');
    if (identity.rows[0]?.name !== name) throw new Error('Disposable database identity mismatch.');
  } finally { await probe.end().catch(() => undefined); }
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/verify-auth-isolated.ts', ...process.argv.slice(2)], {
    stdio: 'inherit', windowsHide: true,
    env: { ...process.env, FG_TEST_DATABASE_URL: target.toString(), PHASE4_DISPOSABLE_DATABASE: 'yes' },
  });
  const [code] = await once(child, 'exit');
  if (code !== 0) process.exitCode = 1;
} finally {
  if (created) {
    try {
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      const remaining = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name]);
      if (remaining.rowCount !== 0) { console.error(`Disposable database cleanup failed: ${name}`); process.exitCode = 1; }
      else console.log(JSON.stringify({ databaseCleanupVerified: true }));
    } catch { console.error(`Disposable database cleanup failed: ${name}`); process.exitCode = 1; }
  }
  await admin.end();
}
