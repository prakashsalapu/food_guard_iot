import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the forward session migration removes only the legacy per-user index', async () => {
  const sql = await readFile('prisma/migrations/202612210002_multi_device_sessions/migration.sql', 'utf8');
  assert.match(sql, /DROP INDEX IF EXISTS "sessions_one_active_per_user";/);
  assert.doesNotMatch(sql, /\b(?:DELETE|UPDATE|ALTER TABLE|DROP TABLE)\b/i);
});

test('the security migration covers sensitive tables and restricts API roles', async () => {
  const sql = await readFile('prisma/migrations/202612210003_protect_public_tables/migration.sql', 'utf8');
  for (const table of ['users', 'sessions', 'auth_tokens', 'profiles', 'donations', 'notifications', '_prisma_migrations']) {
    assert.ok(sql.includes(`'${table}'`), `missing ${table}`);
  }
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.%I FROM PUBLIC/);
  assert.match(sql, /'anon', 'authenticated'/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.%I FROM %I/);
});
