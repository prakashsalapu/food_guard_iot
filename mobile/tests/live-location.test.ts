import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocationFollow, withLocationDeadline, completedDeliveryEvent, gpsLiveStatusDuration, gpsTimestampRetryDelay, gpsUploadCooldown, newerLocation, parseLiveLocation, shouldRetryGpsUpload, trackingSnapshot, isActiveVolunteerDelivery, claimLocation, stableDeliveryAssignment } from '../src/lib/live-location.ts';

test('manual map exploration pauses following until recenter', () => {
  const follow = createLocationFollow();
  assert.equal(follow.following, true);
  follow.explore();
  assert.equal(follow.following, false);
  follow.recenter();
  assert.equal(follow.following, true);
});
test('cached tracking survives transient failures but is hidden immediately after completion or access denial', () => {
  const point = { lat: 17, lng: 78 }, route = { distanceM: 200 };
  const active = trackingSnapshot('IN_TRANSIT', false, point, route);
  assert.equal(active.point, point); assert.equal(active.route, route);
  for (const status of ['DELIVERED', 'REJECTED', 'CANCELLED', 'AWAITING_CLAIM']) {
    assert.deepEqual(trackingSnapshot(status, false, point, route), { enabled: false, point: null, route: null });
  }
  assert.deepEqual(trackingSnapshot('IN_TRANSIT', true, point, route), { enabled: true, point: null, route: null });
});

test('tracking stops on the actual owner-scoped nested backend completion event', () => {
  for (const status of ['DELIVERED', 'REJECTED', 'CANCELLED']) assert.equal(completedDeliveryEvent({ ownerId: 'volunteer', deliveryId: 'delivery', data: { status } }, 'volunteer'), 'delivery');
  assert.equal(completedDeliveryEvent({ ownerId: 'other', deliveryId: 'delivery', data: { status: 'DELIVERED' } }, 'volunteer'), null);
  assert.equal(completedDeliveryEvent({ ownerId: 'volunteer', deliveryId: 'delivery', data: { status: 'IN_TRANSIT' } }, 'volunteer'), null);
  assert.equal(completedDeliveryEvent(undefined, 'volunteer'), null);
});
test('location events reject malformed coordinates and cannot replace newer fixes', () => {
  const point = { id: 'p', lat: 17, lng: 78, accuracyM: 10, capturedAt: '2026-01-01T12:00:00Z', stale: false };
  assert.deepEqual(parseLiveLocation(point), point);
  assert.equal(parseLiveLocation({ ...point, lat: 100 }), null);
  assert.equal(parseLiveLocation({ ...point, accuracyM: -1 }), null);
  assert.equal(parseLiveLocation({ ...point, capturedAt: 'invalid' }), null);
  assert.equal(newerLocation(point, { ...point, capturedAt: '2026-01-01T11:00:00Z' }), point);
});

test('rejected GPS timestamps back off without slowing accepted updates', () => {
  assert.equal(gpsUploadCooldown(409), 30000);
  assert.equal(gpsUploadCooldown(503), 4000);
  assert.equal(gpsUploadCooldown(undefined), 4000);
});

test('live GPS status expires with the same freshness and accuracy limits as the map', () => {
  assert.equal(gpsLiveStatusDuration(100000, 10, 101000), 54000);
  assert.equal(gpsLiveStatusDuration(100000, 10, 155000), 0);
  assert.equal(gpsLiveStatusDuration(100000, 101, 101000), 0);
  assert.equal(gpsLiveStatusDuration(100000, 53.28, 101000), 54000);
  assert.equal(gpsLiveStatusDuration(100000, 10, 89000), 66000);
  assert.equal(gpsLiveStatusDuration(100000, 10, 69999), 0);
  assert.equal(gpsLiveStatusDuration(NaN, 10, 101000), 0);
});

test('GPS upload retries are bounded to fresh fixes and temporary failures', () => {
  assert.equal(shouldRetryGpsUpload(undefined, 0, 1000), true);
  assert.equal(shouldRetryGpsUpload(503, 1, 5000), true);
  assert.equal(shouldRetryGpsUpload(401, 0, 1000), false);
  assert.equal(shouldRetryGpsUpload(403, 0, 1000), false);
  assert.equal(shouldRetryGpsUpload(500, 2, 1000), false);
  assert.equal(shouldRetryGpsUpload(500, 0, 10000), false);
});

test('clock retry waits for server time without changing a fresh fix', () => {
  const server = Date.parse('2026-12-30T05:43:36Z');
  assert.equal(gpsTimestampRetryDelay(server + 820, 'Wed, 30 Dec 2026 05:43:36 GMT', server + 827), 1070);
  assert.equal(gpsTimestampRetryDelay(server + 9000, 'Wed, 30 Dec 2026 05:43:36 GMT', server + 9000), 9250);
  assert.equal(gpsTimestampRetryDelay(server + 11000, 'Wed, 30 Dec 2026 05:43:36 GMT', server + 11000), null);
  assert.equal(gpsTimestampRetryDelay(server + 820, 'Wed, 30 Dec 2026 05:43:36 GMT', server + 15000), null);
  assert.equal(gpsTimestampRetryDelay(server + 820, null, server + 827), null);
  assert.equal(gpsTimestampRetryDelay(server + 820, 'invalid', server + 827), null);
});


test('a GPS acquisition stall releases the action and permits a later fresh fix', async () => {
  await assert.rejects(withLocationDeadline(() => new Promise(() => {}), 5), /GPS is taking too long/);
  assert.equal(await withLocationDeadline(async () => 'fresh'), 'fresh');
});


test('local GPS advances navigation during upload failure without crossing authorization scopes', async () => {
  const {navigationDeviceFix,navigationLocation}=await import('../src/lib/live-location.ts');
  const now=Date.parse('2027-01-01T12:00:00Z');
  const position={timestamp:now,coords:{latitude:12,longitude:77,accuracy:5}};
  const point=navigationDeviceFix(position,now)!;
  const shared={...point,id:'server',capturedAt:new Date(now-5000).toISOString()};
  const local={owner:'volunteer-a',deliveryId:'delivery-a',point};
  assert.equal(navigationLocation(shared,local,'volunteer-a','delivery-a',true),point);
  assert.equal(navigationLocation(shared,local,'other','delivery-a',true),shared);
  assert.equal(navigationLocation(shared,local,undefined,'delivery-a',true),shared);
  assert.equal(navigationLocation(shared,local,'volunteer-a','other',true),shared);
  assert.equal(navigationLocation(shared,local,'volunteer-a','delivery-a',false),null);
  assert.equal(navigationDeviceFix(position,now+15001),null);
  assert.equal(navigationDeviceFix({...position,coords:{...position.coords,accuracy:51}},now),null);
});

test('claim uses a recent accurate cached fix and falls back to a current fix', async () => {
  const now = Date.now();
  const recent = { timestamp: now, coords: { latitude: 12, longitude: 77, accuracy: 10 } };
  let reads = 0;
  const current = async () => { reads++; return recent; };
  assert.equal(await claimLocation(async () => recent, current), recent);
  assert.equal(reads, 0);
  assert.equal(await claimLocation(async () => ({ ...recent, timestamp: now - 16000 }), current), recent);
  assert.equal(await claimLocation(async () => ({ ...recent, coords: { ...recent.coords, accuracy: 51 } }), current), recent);
  assert.equal(reads, 2);
});

test('unchanged volunteer assignments retain their identity', () => {
  const assignment = { owner: 'volunteer', id: 'delivery' };
  assert.equal(stableDeliveryAssignment(assignment, 'volunteer', 'delivery'), assignment);
  assert.notEqual(stableDeliveryAssignment(assignment, 'volunteer', 'other'), assignment);
  assert.equal(stableDeliveryAssignment(assignment, 'volunteer', undefined), undefined);
});

test('only authoritative active custody statuses permit tracking and block another claim', () => {
  for (const status of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD']) assert.equal(isActiveVolunteerDelivery(status), true);
  for (const status of ['CANCELLED', 'DELIVERED', 'REJECTED', 'RELEASED', 'AWAITING_CLAIM', 'UNKNOWN']) assert.equal(isActiveVolunteerDelivery(status), false);
  for (const status of ['RELEASED', 'AWAITING_CLAIM']) assert.equal(completedDeliveryEvent({ ownerId: 'volunteer', deliveryId: 'delivery', data: { status } }, 'volunteer'), 'delivery');
});
