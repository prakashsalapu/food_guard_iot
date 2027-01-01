import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepClaimKey } from '../src/lib/claim-retry.ts';
test('uncertain claim outcomes retain their idempotency key', () => {
  assert.equal(keepClaimKey(undefined), true);
  assert.equal(keepClaimKey(503), true);
  assert.equal(keepClaimKey(408), true);
  assert.equal(keepClaimKey(429), true);
  assert.equal(keepClaimKey(409), false);
  assert.equal(keepClaimKey(400), false);
});
