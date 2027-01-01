import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expiryText } from '../src/lib/expiry.ts';
test('food use-by labels reflect invalid, expired and urgent deadlines', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  assert.equal(expiryText('bad', now), 'Use-by time unavailable');
  assert.equal(expiryText('2026-01-01T12:00:00Z', now), 'Use-by passed');
  assert.equal(expiryText('2026-01-01T12:30:00Z', now), 'Urgent · 0h 30m left');
  assert.equal(expiryText('2026-01-01T14:00:00Z', now, false), '2h 0m until declared use-by');
});
