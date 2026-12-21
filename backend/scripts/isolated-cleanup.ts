import assert from 'node:assert/strict';
import pg from 'pg';

// Use a fresh connection: a failed migration can leave its connection inside an
// aborted transaction, where DROP SCHEMA itself would fail.
export async function cleanupAuthSchema(connectionString: string, schema: string) {
  assert.match(schema, /^fg_auth_verify_[a-f0-9]{12}$/);
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 30000 });
  try {
    await client.connect();
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    const result = await client.query('SELECT 1 FROM pg_namespace WHERE nspname=$1', [schema]);
    assert.equal(result.rowCount, 0);
  } finally {
    await client.end().catch(() => undefined);
  }
}
