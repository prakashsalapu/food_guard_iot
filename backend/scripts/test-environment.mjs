/* global process, URL, fetch, AbortSignal */
import { devNull } from 'node:os';

export function fixedIpv4Lookup(ip) {
  return (_host, options, callback) => options.all
    ? callback(null, [{ address: ip, family: 4 }])
    : callback(null, ip, 4);
}

// Test runners never infer a database target from the normal application .env.
export function assertTestDatabase(value) {
  if (!value) throw new Error('Set FG_TEST_DATABASE_URL explicitly for the verified development project.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid test database URL.'); }
  const direct = url.hostname === 'db.vywwmvcnctkjmctrzdxl.supabase.co';
  const pooler = /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname)
    && decodeURIComponent(url.username) === 'postgres.vywwmvcnctkjmctrzdxl';
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || (!direct && !pooler))
    throw new Error('Test database must be the verified non-production development project.');
  return value;
}

export function configureTestEnvironment(settings = process.env) {
  const database = assertTestDatabase(settings.FG_TEST_DATABASE_URL);
  const direct = settings.FG_TEST_DIRECT_URL ? assertTestDatabase(settings.FG_TEST_DIRECT_URL) : undefined;
  settings.DATABASE_URL = database;
  if (direct) settings.DIRECT_URL = direct;
  else delete settings.DIRECT_URL;
  // Do not let dotenv silently fill missing test settings from the runtime .env.
  settings.DOTENV_CONFIG_PATH = devNull;
  delete settings.DOTENV_CONFIG_OVERRIDE;
  delete settings.SHADOW_DATABASE_URL;
  return settings;
}

export function assertIsolatedBrowserEnvironment(settings = process.env) {
  if (settings.FG_BROWSER_TEST !== 'yes' || settings.FG_ISOLATED_BROWSER !== 'yes')
    throw new Error('Run this workflow through the isolated browser verification runner.');
  const target = new URL(assertTestDatabase(settings.FG_TEST_DATABASE_URL));
  const schema = target.searchParams.get('schema');
  if (!schema || !/^fg_frontend_verify_[a-f0-9]{12}$/.test(schema) ||
      target.searchParams.get('options') !== `-c search_path=${schema},public,extensions`)
    throw new Error('A runner-created isolated browser schema is required.');
}

export async function assertIsolatedBrowserServer(settings = process.env, request = fetch) {
  assertIsolatedBrowserEnvironment(settings);
  if (!settings.FG_ISOLATED_SERVER_PROOF) throw new Error('The isolated server proof is required.');
  let response;
  try {
    response = await request('http://127.0.0.1:5084/__foodguard_test_guard', {
      headers: { 'X-FoodGuard-Test-Guard': settings.FG_ISOLATED_SERVER_PROOF },
      signal: AbortSignal.timeout(3000),
    });
  } catch { throw new Error('The isolated browser server is unavailable.'); }
  if (response.status !== 204) throw new Error('The browser server is not the runner-owned isolated fixture.');
}

// This separate opt-in path never broadens the existing Supabase test guard.
export function assertLocalMobileTarget(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('An explicit local mobile test database URL is required.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || (url.port && url.port !== '5432') || url.username !== 'foodguard_mobile_test' || !url.password || url.pathname !== '/foodguard_mobile_test' || url.search || url.hash)
    throw new Error('Local mobile tests require the dedicated loopback database and restricted user without URL options.');
  return value;
}
export async function configureLocalMobileEnvironment(settings = process.env) {
  const value = assertLocalMobileTarget(settings.FG_TEST_DATABASE_URL);
  if (settings.FG_TEST_DIRECT_URL && settings.FG_TEST_DIRECT_URL !== value) throw new Error('The mobile direct URL must match the verified target.');
  for (const name of ['PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGSERVICE', 'PGSERVICEFILE', 'PGOPTIONS', 'PGPASSWORD']) {
    if (settings[name]) throw new Error('Remove inherited PostgreSQL connection overrides before running local mobile tests.');
  }
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: value, connectionTimeoutMillis: 5000, ssl: false });
  try {
    await client.connect();
    const result = await client.query(`SELECT current_database() AS db, current_user AS role, inet_server_addr()::text AS host,
      r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls,
      (SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()) AS owner,
      EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS has_memberships,
      EXISTS(SELECT 1 FROM pg_extension WHERE extname='postgis') AS postgis,
      EXISTS(SELECT 1 FROM pg_extension WHERE extname='btree_gist') AS btree_gist
      FROM pg_roles r WHERE r.rolname=current_user`);
    const row = result.rows[0];
    if (!row || row.db !== 'foodguard_mobile_test' || row.role !== 'foodguard_mobile_test' || row.host !== '127.0.0.1/32' && row.host !== '127.0.0.1' || row.owner !== row.role || row.rolsuper || row.rolcreatedb || row.rolcreaterole || row.rolreplication || row.rolbypassrls || row.has_memberships || !row.postgis || !row.btree_gist) throw new Error('Local mobile database identity or restricted privileges could not be verified.');
  } catch (error) {
    if (error instanceof Error && error.message === 'Local mobile database identity or restricted privileges could not be verified.') throw error;
    throw new Error('Unable to verify the local mobile test database.');
  } finally { await client.end().catch(() => {}); }
  settings.DATABASE_URL = value;
  settings.DIRECT_URL = value;
  settings.DOTENV_CONFIG_PATH = devNull;
  settings.NODE_ENV = 'test';
  delete settings.DOTENV_CONFIG_OVERRIDE;
  delete settings.SHADOW_DATABASE_URL;
  return settings;
}
