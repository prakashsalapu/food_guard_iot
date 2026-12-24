import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devNull } from 'node:os';
import { assertIsolatedBrowserEnvironment, assertIsolatedBrowserServer, assertTestDatabase, configureTestEnvironment } from '../scripts/test-environment.mjs';

test('isolated test configuration rejects missing and production database targets', () => {
  const production = 'postgresql://postgres.azpwhfvzhtzfntdenclp:fixture@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres';
  const development = 'postgresql://postgres.vywwmvcnctkjmctrzdxl:fixture@aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
  assert.throws(() => configureTestEnvironment({ DATABASE_URL: production }));
  assert.throws(() => assertTestDatabase(production));
  assert.throws(() => assertTestDatabase('postgresql://postgres.vywwmvcnctkjmctrzdxl:fixture@example.invalid/postgres'));
  assert.throws(() => configureTestEnvironment({ FG_TEST_DATABASE_URL: development, FG_TEST_DIRECT_URL: production }));
  const env = configureTestEnvironment({ DATABASE_URL: production, DIRECT_URL: production, SHADOW_DATABASE_URL: production, FG_TEST_DATABASE_URL: development });
  assert.equal(env.DATABASE_URL, development);
  assert.equal(env.DIRECT_URL, undefined);
  assert.equal(env.SHADOW_DATABASE_URL, undefined);
  assert.equal(env.DOTENV_CONFIG_PATH, devNull);
});

test('browser workflows require a response from the runner-owned fixture server', async () => {
  const target = new URL('postgresql://postgres.vywwmvcnctkjmctrzdxl:fixture@aws-0-ap-south-1.pooler.supabase.com:5432/postgres');
  target.searchParams.set('schema', 'fg_frontend_verify_123456789abc');
  target.searchParams.set('options', '-c search_path=fg_frontend_verify_123456789abc,public,extensions');
  const env = { FG_BROWSER_TEST: 'yes', FG_ISOLATED_BROWSER: 'yes', FG_TEST_DATABASE_URL: target.toString(), FG_ISOLATED_SERVER_PROOF: 'test-proof' };
  const ok = (async (_url, options) => {
    assert.equal(new Headers(options?.headers).get('X-FoodGuard-Test-Guard'), 'test-proof');
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  await assertIsolatedBrowserServer(env, ok);
  await assert.rejects(assertIsolatedBrowserServer(env, (async () => new Response(null, { status: 404 })) as typeof fetch));
  await assert.rejects(assertIsolatedBrowserServer({ ...env, FG_ISOLATED_SERVER_PROOF: '' }, ok));
});

test('legacy browser workflows require the verified runner and its isolated schema', () => {
  const development = new URL('postgresql://postgres.vywwmvcnctkjmctrzdxl:fixture@aws-0-ap-south-1.pooler.supabase.com:5432/postgres');
  assert.throws(() => assertIsolatedBrowserEnvironment({ FG_TEST_DATABASE_URL: development.toString() }));
  const env = { FG_BROWSER_TEST: 'yes', FG_ISOLATED_BROWSER: 'yes', FG_TEST_DATABASE_URL: development.toString() };
  assert.throws(() => assertIsolatedBrowserEnvironment(env));
  development.searchParams.set('schema', 'fg_frontend_verify_123456789abc');
  development.searchParams.set('options', '-c search_path=fg_frontend_verify_123456789abc,public,extensions');
  env.FG_TEST_DATABASE_URL = development.toString();
  assert.doesNotThrow(() => assertIsolatedBrowserEnvironment(env));
  development.searchParams.set('options', '-c search_path=public');
  env.FG_TEST_DATABASE_URL = development.toString();
  assert.throws(() => assertIsolatedBrowserEnvironment(env));
});


test('browser workflows reject an unreachable fixture server', async () => {
  const target = new URL('postgresql://postgres.vywwmvcnctkjmctrzdxl:fixture@aws-0-ap-south-1.pooler.supabase.com:5432/postgres');
  target.searchParams.set('schema', 'fg_frontend_verify_123456789abc');
  target.searchParams.set('options', '-c search_path=fg_frontend_verify_123456789abc,public,extensions');
  const env = { FG_BROWSER_TEST: 'yes', FG_ISOLATED_BROWSER: 'yes', FG_TEST_DATABASE_URL: target.toString(), FG_ISOLATED_SERVER_PROOF: 'test-proof' };
  await assert.rejects(assertIsolatedBrowserServer(env, (async () => { throw new Error('Connection refused'); }) as typeof fetch), /isolated browser server is unavailable/);
});
