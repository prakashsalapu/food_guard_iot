import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pushContexts } from '../src/notifications/context.js';
import type { getPrisma } from '../src/database/client.js';

test('push enrichment batches recipients and constrains names to owned notifications', async () => {
  let calls = 0; let sql = '';
  const db = { $queryRaw: async (query: { sql: string }) => { calls++; sql = query.sql; return [{ id: 'job-1', context: { donorName: 'Donor', quantity: '5', unit: 'SERVING', category: 'BAKERY' } }]; } } as unknown as ReturnType<typeof getPrisma>;
  const contexts = await pushContexts(db, ['10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002']);
  assert.equal(calls, 1);
  assert.match(sql, /n\.owner_id=t\.owner_id/);
  assert.match(sql, /j\.volunteer_id=n\.owner_id/);
  assert.equal(contexts.get('job-1')?.donorName, 'Donor');
  assert.equal((await pushContexts(db, [])).size, 0);
  assert.equal(calls, 1);
});
