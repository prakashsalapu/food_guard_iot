import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isCancelAction } from '../src/lib/cancel-action.ts';

test('cancellation actions are distinguished from cancelled status filters', () => {
  for (const title of ['Cancel', 'Cancel reservation', 'Cancel editing', 'Confirm cancellation', 'Cancelling…']) assert.equal(isCancelAction(title), true, title);
  for (const title of ['Cancelled', 'Cancelled ✓', 'View donation']) assert.equal(isCancelAction(title), false, title);
});
