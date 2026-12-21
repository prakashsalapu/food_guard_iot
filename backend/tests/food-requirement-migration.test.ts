import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('requirement migration resolves PostGIS when Prisma selects only the public schema', async () => {
  const sql = await readFile('prisma/migrations/202612200001_food_requirements/migration.sql', 'utf8');
  assert.match(sql, /^\s*BEGIN;\s*SET LOCAL search_path\s*=\s*public,\s*extensions;\s*CREATE TYPE/i);
});

test('requirement migration prevents direct access through Supabase API roles', async () => {
  const sql = await readFile('prisma/migrations/202612200001_food_requirements/migration.sql', 'utf8');
  assert.match(sql, /ALTER TABLE "food_requirements" ENABLE ROW LEVEL SECURITY/i);
  for (const role of ['PUBLIC', 'anon', 'authenticated']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON TABLE "food_requirements" FROM ${role}`, 'i'));
  }
});
