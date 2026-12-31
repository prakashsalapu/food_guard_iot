import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { evaluateArrival, arrivalPermitsAction, demoArrivalBypass } from '../src/deliveries/arrival.js';

test('pickup and dropoff use the same inclusive 50 metre GPS rule', () => {
  for (const phase of ['pickup', 'dropoff'] as const) {
    for (const metres of [0, 49, 50]) assert.equal(evaluateArrival(metres, 20, 15, phase), 'arrived');
    assert.equal(evaluateArrival(51, 20, 1, phase), 'away');
    assert.equal(evaluateArrival(1, 20.1, 1, phase), 'unavailable');
    assert.equal(evaluateArrival(1, 1, 15.1, phase), 'unavailable');
    assert.equal(evaluateArrival(1, 1, -1, phase), 'unavailable');
  }
  assert.equal(arrivalPermitsAction('arrived'), true);
  assert.equal(arrivalPermitsAction('away'), false);
  assert.equal(arrivalPermitsAction('unavailable'), false);
});

test('arrival checks use the assigned stop and the latest delivery fix', async () => {
  const { arrivalForJob } = await import('../src/deliveries/arrival.js');
  let queryText = '';
  const tx = { $queryRaw: async (query: { strings: readonly string[] }) => { queryText = query.strings.join('?'); return [{ distanceM: 12, accuracyM: 15, ageSeconds: 4 }]; } };
  const result = await arrivalForJob(tx as never, { id: 'delivery' } as never, 'dropoff');
  assert.equal(result.status, 'arrived');
  assert.match(queryText, /location_history/);
  assert.match(queryText, /volunteer_id=j.volunteer_id/);
  assert.match(queryText, /pickup_at/);
});

test('dropoff permits OTP within 50 metres only with a fresh accurate fix', () => {
  for (const metres of [0, 25, 49, 50]) assert.equal(evaluateArrival(metres, 20, 15, 'dropoff'), 'arrived');
  assert.equal(evaluateArrival(51, 20, 1, 'dropoff'), 'away');
  assert.equal(evaluateArrival(25, 20, 15.1, 'dropoff'), 'unavailable');
  assert.equal(evaluateArrival(25, 20.1, 1, 'dropoff'), 'unavailable');
});



test('demo arrival bypass requires the explicitly enabled local mobile test target', () => {
  const local = { NODE_ENV: 'test', FG_MOBILE_TEST: '1', FG_DEMO_ARRIVAL_BYPASS: 'true', DATABASE_URL: 'postgresql://foodguard_mobile_test:secret@127.0.0.1:5432/foodguard_mobile_test' };
  assert.equal(demoArrivalBypass(local), true);
  assert.equal(demoArrivalBypass({ ...local, NODE_ENV: 'production' }), false);
  assert.equal(demoArrivalBypass({ ...local, FG_DEMO_ARRIVAL_BYPASS: 'false' }), false);
  assert.equal(demoArrivalBypass({ ...local, FG_MOBILE_TEST: undefined }), false);
  assert.equal(demoArrivalBypass({ ...local, DATABASE_URL: 'postgresql://foodguard_mobile_test:secret@example.com/foodguard_mobile_test' }), false);
});
