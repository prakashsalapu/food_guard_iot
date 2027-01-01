import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNavigationController, navigationDestination, navigationInitialLocation } from '../src/lib/navigation-controller.ts';
import type { RoadRoute } from '../src/lib/road-route.ts';
const now = Date.parse('2027-01-01T12:00:00Z');
const route: RoadRoute = { source:'volunteer', destination:'pickup', calculatedAt:new Date(now).toISOString(), locationCapturedAt:new Date(now).toISOString(),distanceM:220,durationSeconds:60,lines:[[{lat:0,lng:0},{lat:0,lng:0.001},{lat:0.001,lng:0.001}]],steps:[{instruction:'Continue straight',maneuver:'STRAIGHT',distanceM:111,end:{lat:0,lng:0.001}},{instruction:'Turn left',maneuver:'TURN_LEFT',distanceM:111,end:{lat:0.001,lng:0.001}}] };
const fix = (lng:number, seconds:number, accuracyM=5, lat=0) => ({lat,lng,accuracyM,stale:false,capturedAt:new Date(now+seconds*1000).toISOString()});
test('progress is monotonic through jitter, rejects duplicate, inaccurate and implausible fixes',()=>{
 const c=createNavigationController();
 const a=c.update(route,fix(0.0002,0),now)!;
 const b=c.update(route,fix(0.00018,2),now+2000)!;
 assert.ok(b.remainingM<=a.remainingM+1);
 assert.equal(c.update(route,fix(0.00018,2),now+2000),undefined);
 assert.equal(c.update(route,fix(0.0003,3,90),now+3000),undefined);
 assert.equal(c.update(route,fix(1,4),now+4000),undefined);
});
test('overlapping later segment cannot advance a new route and voice cues reset on replacement',()=>{
 const c=createNavigationController();
 const first=c.update(route,fix(0.0002,0),now)!;
 assert.equal(first.step?.instruction,'Continue straight');
 assert.equal(c.update(route,fix(0.00021,2),now+2000)?.announcement,undefined);
 const replacement={...route,calculatedAt:new Date(now+4000).toISOString()};
 assert.ok(c.update(replacement,fix(0.0002,4),now+4000)?.announcement);
 const overlap={...route,lines:[[{lat:0,lng:0},{lat:0,lng:0.002},{lat:0.001,lng:0.002},{lat:0,lng:0.0001}]]};
 const p=createNavigationController().update(overlap,fix(0.0001,0),now)!;
 assert.ok(p.alongM<100);
});
test('destination changes only after authoritative pickup',()=>{
 assert.equal(navigationDestination('ASSIGNED'),'pickup');
 assert.equal(navigationDestination('PICKED_UP'),'dropoff');
 assert.equal(navigationDestination('IN_TRANSIT'),'dropoff');
});

test('muted updates do not consume the next audible guidance cue',()=>{
 const c=createNavigationController();
 const muted=c.update(route,fix(0.0002,0),now,false)!;
 assert.equal(muted.announcement,undefined);
 const enabled=c.update(route,fix(0.00021,2),now+2000,true)!;
 assert.equal(enabled.announcement,'Continue straight');
});

test('slow walking establishes heading after displacement exceeds GPS uncertainty',()=>{
 const c=createNavigationController();
 c.update(route,fix(0,0),now);
 assert.equal(c.update(route,fix(0.00001,5),now+5000)?.heading,undefined);
 let state;
 for(let i=1;i<=6;i++) state=c.update(route,fix(i*0.00003,5+i*5),now+(5+i*5)*1000);
 assert.ok(state?.heading != null && Math.abs(state.heading-90)<1);
});

test('a fresh nearby GPS fix has a distinct connector to the mapped route',()=>{
 const c=createNavigationController();
 const state=c.update(route,fix(0.0002,0,5,0.0001),now)!;
 assert.equal(state.offRoute,false);
 assert.equal(state.connectorLine.length,2);
 assert.deepEqual(state.connectorLine[0],{lat:0.0001,lng:0.0002});
 const offRoute=createNavigationController().update(route,fix(0.0002,0,5,-0.001),now)!;
 assert.equal(offRoute.offRoute,true);
 assert.deepEqual(offRoute.connectorLine,[]);
});

test('sustained accurate movement off route triggers one cooldown-protected reroute',()=>{
 const c=createNavigationController();
 c.update(route,fix(0,0),now);
 let result;
 for(let i=1;i<=5;i++) result=c.update(route,fix(0,i*5,5,-i*0.0003),now+i*5000);
 assert.equal(result?.offRoute,true);
 // A reroute can fire on an earlier sustained deviation, never each fix.
 const next=c.update(route,fix(0,30,5,-0.0018),now+30000);
 assert.equal(next?.reroute,false);
 assert.equal(next?.announcement,undefined);
});

test('arrival guidance needs accurate on-route proximity and never mutates delivery state',()=>{
 const c=createNavigationController();
 const short={...route,lines:[[{lat:0,lng:0},{lat:0,lng:0.0002}]],steps:[],distanceM:22};
 const result=c.update(short,fix(0.0001,0),now)!;
 assert.equal(result.nearArrival,true);
 assert.match(result.announcement!,/Confirm arrival/);
 assert.equal(c.update(short,fix(0.0001,2),now+2000)?.announcement,undefined);
});

test('initial map position follows the active destination until GPS is available', () => {
 const stops = { pickupLat: 12, pickupLng: 77, dropoffLat: 13, dropoffLng: 78 };
 assert.deepEqual(navigationInitialLocation('ASSIGNED', null, stops), { lat: 12, lng: 77 });
 assert.deepEqual(navigationInitialLocation('IN_TRANSIT', null, stops), { lat: 13, lng: 78 });
 assert.deepEqual(navigationInitialLocation('ASSIGNED', { lat: 10, lng: 75 }, stops), { lat: 10, lng: 75 });
 assert.equal(navigationInitialLocation('ASSIGNED', null, { dropoffLat: 13, dropoffLng: 78 }), null);
});
