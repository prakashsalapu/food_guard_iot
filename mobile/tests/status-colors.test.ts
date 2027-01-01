import assert from 'node:assert/strict';
import { test } from 'node:test';
import { statusColors } from '../src/lib/status-colors.ts';
test('delivery status colors retain distinct safety and lifecycle tones', () => {
  assert.deepEqual(statusColors('on hold'), { color: '#9a3412', backgroundColor: '#ffedd5' });
  assert.deepEqual(statusColors('delivered'), { color: '#ffffff', backgroundColor: '#15803d' });
  assert.deepEqual(statusColors('cancelled'), { color: '#374151', backgroundColor: '#f3f4f6' });
  assert.notDeepEqual(statusColors('rejected'), statusColors('available'));
});
