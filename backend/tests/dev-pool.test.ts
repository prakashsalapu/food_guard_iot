import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localPoolLimit } from '../scripts/dev-pool.mjs';

test('paired development reserves shared session pool capacity while respecting explicit settings', () => {
  const session = { DATABASE_URL: 'postgresql://user:password@region.pooler.supabase.com:5432/postgres' };
  assert.equal(localPoolLimit(session, true), '3');
  assert.equal(localPoolLimit({ ...session, DATABASE_POOL_MAX: '5' }, true), '5');
  assert.equal(localPoolLimit(session, false), undefined);
  assert.equal(localPoolLimit({ DATABASE_URL: 'postgresql://user:password@region.pooler.supabase.com:6543/postgres' }, true), undefined);
  assert.equal(localPoolLimit({ DATABASE_URL: 'postgresql://user:password@localhost:5432/postgres' }, true), undefined);
});
