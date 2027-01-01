import assert from 'node:assert/strict';
import { test } from 'node:test';
import { donorDonationPath } from '../src/lib/donor-list.ts';
test('donation filters retain status, category and escaped search without empty filters', () => {
  const filtered = new URL(donorDonationPath({ search: ' rice & dal ', status: 'RESERVED', category: 'COOKED' }), 'https://example.test').searchParams;
  assert.equal(filtered.get('search'), 'rice & dal');
  assert.equal(filtered.get('status'), 'RESERVED');
  assert.equal(filtered.get('category'), 'COOKED');
  const empty = new URL(donorDonationPath({ search: ' ', status: '', category: '' }), 'https://example.test').searchParams;
  assert.equal(empty.has('search'), false);
  assert.equal(empty.has('status'), false);
  assert.equal(empty.has('category'), false);
});
