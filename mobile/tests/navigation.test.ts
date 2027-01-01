import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeProgress, advanceOffRoute } from '../src/lib/navigation.ts';
import { parseRoadRoute } from '../src/lib/road-route.ts';

test('simulated route fixes advance remaining distance without inventing instructions', () => {
  const line = [{lat:0,lng:0},{lat:0,lng:0.001},{lat:0.001,lng:0.001}];
  const first = routeProgress(line[0],line,[],120)!;
  const later = routeProgress(line[1],line,[],120)!;
  assert.ok(later.remainingM < first.remainingM);
  assert.equal(later.step, undefined);
  assert.equal(advanceOffRoute(2, 80, 10, 0, 0, 15000).reroute, true);
  assert.equal(advanceOffRoute(2, 80, 100, 0, 0, 15000).reroute, false);
});

test('route parsing filters malformed provider instructions', () => {
  const timestamp = new Date().toISOString();
  const parsed = parseRoadRoute({source:'volunteer',destination:'pickup',distanceM:10,durationSeconds:20,lines:[],calculatedAt:timestamp,locationCapturedAt:timestamp,steps:[{instruction:'Turn left',maneuver:'TURN_LEFT',distanceM:10},{instruction:42}]},'pickup',timestamp);
  assert.equal(parsed?.steps?.length,1);
});
