import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativePushDestination, parseNativePush, taskPushData } from '../src/lib/native-push-data.ts';
const id = 'e6054fdc-cc65-47db-b1a0-7dabb157fd29';
const now = Date.parse('2026-12-31T10:00:00Z');
const push = { eventId: id, notificationId: id, ownerId: id, createdAt: new Date(now).toISOString(), path: `/volunteer/history/${id}` };
test('native background task parses FCM dataString and rejects stale or malformed payloads', () => {
  assert.deepEqual(parseNativePush(taskPushData({ notification: null, data: { dataString: JSON.stringify(push) } }), now), push);
  assert.deepEqual(parseNativePush(taskPushData({ data: push }), now), push);
  const androidFlat = { ...push, body: 'Checking production notification delivery.', dataString: 'Checking production notification delivery.' };
  assert.deepEqual(parseNativePush(taskPushData({ notification: null, data: androidFlat }), now), androidFlat);
  assert.equal(parseNativePush(taskPushData({ data: { ...androidFlat, ownerId: 'invalid' } }), now), null);
  assert.equal(taskPushData({ data: { dataString: '{bad' } }), null);
  assert.equal(parseNativePush({ ...push, ownerId: 'other' }, now), null);
  assert.equal(parseNativePush(push, now + 3600001), null);
  assert.deepEqual(parseNativePush(push, now + 86400000, Infinity), push, 'tapping an older notification can still reach authenticated navigation');
  assert.equal(parseNativePush(push, now - 30001), null);
});
test('push deep links translate backend paths to existing role-specific screens', () => {
  assert.deepEqual(nativePushDestination(push.path, 'VOLUNTEER'), { pathname: '/volunteer/delivery', params: { id } });
  assert.deepEqual(nativePushDestination(`/donor/donations/${id}`, 'DONOR'), { pathname: '/donor/detail', params: { id } });
  assert.deepEqual(nativePushDestination(`/orphanage/donations/${id}`, 'ORPHANAGE'), { pathname: '/orphanage/food', params: { id } });
  assert.deepEqual(nativePushDestination(`/admin/deliveries/${id}`, 'ADMIN'), { pathname: '/admin/delivery', params: { id } });
  assert.deepEqual(nativePushDestination(`/donor/requests?requirement=${id}`, 'DONOR'), { pathname: '/donor/activity', params: { view: 'requests', requirement: id } });
  for (const path of [`/donor/deliveries/${id}`, 'https://evil.example', '//evil.example', '/volunteer/history/../admin', `/volunteer/history/${id}?redirect=https://evil.example`]) assert.equal(nativePushDestination(path, 'VOLUNTEER'), null);
});
