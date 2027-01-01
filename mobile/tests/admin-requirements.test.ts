import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminRequirementsPath } from '../src/lib/admin-requirements.ts';
test('admin requirements queries preserve paging and escaped filters', () => {
  const query = new URL(adminRequirementsPath(2, 'rice & dal', 'PENDING'), 'https://example.test').searchParams;
  assert.equal(query.get('source'), 'requirements');
  assert.equal(query.get('page'), '2');
  assert.equal(query.get('search'), 'rice & dal');
  assert.equal(query.get('status'), 'PENDING');
});
