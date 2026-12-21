import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanupAuthSchema } from '../scripts/isolated-cleanup.js';

test('isolated cleanup rejects any schema outside the generated authentication namespace', async () => {
  for (const name of ['public', 'fg_auth_verify_', 'fg_auth_verify_123456789abc"; DROP SCHEMA public; --']) {
    await assert.rejects(cleanupAuthSchema('invalid', name));
  }
});
