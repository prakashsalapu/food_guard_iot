/* global process, URL, fetch, AbortSignal */
import { devNull } from 'node:os';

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
