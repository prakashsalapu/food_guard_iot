import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { evaluateArrival, arrivalPermitsAction } from '../src/deliveries/arrival.js';

test('arrival respects five metre target, explicit fallback, accuracy and freshness', () => {
  assert.equal(evaluateArrival(5, 5, 15), 'arrived');
  assert.equal(evaluateArrival(5.1, 5, 1), 'confirm');
  assert.equal(evaluateArrival(15, 15, 1), 'confirm');
  assert.equal(evaluateArrival(20, 20, 1), 'confirm');
  assert.equal(evaluateArrival(20.1, 20, 1), 'away');
  assert.equal(evaluateArrival(1, 20.1, 1), 'unavailable');
  assert.equal(evaluateArrival(1, 1, 15.1), 'unavailable');
  assert.equal(evaluateArrival(1, 1, -1), 'unavailable');
  assert.equal(arrivalPermitsAction('arrived', false), true);
  assert.equal(arrivalPermitsAction('confirm', false), false);
  assert.equal(arrivalPermitsAction('confirm', true), true);
  assert.equal(arrivalPermitsAction('away', true), false);
  assert.equal(arrivalPermitsAction('unavailable', true), false);
});

test('arrival checks use the assigned stop and the latest delivery fix', async () => {
  const { arrivalForJob } = await import('../src/deliveries/arrival.js');
  let queryText = '';
  const tx = { $queryRaw: async (query: { strings: readonly string[] }) => { queryText = query.strings.join('?'); return [{ distanceM: 12, accuracyM: 15, ageSeconds: 4 }]; } };
  const result = await arrivalForJob(tx as never, { id: 'delivery' } as never, 'dropoff');
  assert.equal(result.status, 'confirm');
  assert.match(queryText, /location_history/);
  assert.match(queryText, /volunteer_id=j.volunteer_id/);
  assert.match(queryText, /pickup_at/);
});
