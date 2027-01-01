import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trackingSteps, countdown } from '../src/lib/delivery-presentation.ts';
test('Delivered cannot be highlighted before backend completion', () => {
 const steps = [{id:'IN_TRANSIT',label:'In Transit',state:'active',timestamp:'2026-12-31T12:00:00Z'},{id:'DELIVERED',label:'Delivered',state:'active',timestamp:null}];
 for(const status of ['ASSIGNED','IN_TRANSIT','HOLD','REJECTED','CANCELLED']) assert.equal(trackingSteps(status,steps)[1].state,'pending');
 assert.deepEqual(trackingSteps('IN_TRANSIT',steps)[0],steps[0]);
 assert.equal(trackingSteps('DELIVERED',steps)[1].state,'completed');
});
test('OTP timers use MM:SS and never show negative values', () => {
 assert.equal(countdown(60000),'01:00'); assert.equal(countdown(1000),'00:01'); assert.equal(countdown(0),'00:00'); assert.equal(countdown(-1000),'00:00'); assert.equal(countdown(125000),'02:05');
});
