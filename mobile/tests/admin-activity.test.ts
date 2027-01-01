import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasNextActivityPage } from '../src/lib/admin-activity.ts';
test('admin account activity pages stop at the server-reported total', () => {
  assert.equal(hasNextActivityPage(1, 20, 21), true);
  assert.equal(hasNextActivityPage(2, 20, 21), false);
  assert.equal(hasNextActivityPage(1, 20, 20), false);
  assert.equal(hasNextActivityPage(1, 0, 21), false);
});
