import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notificationAge, notificationDay, notificationPresentation } from '../src/lib/notification-presentation.ts';
const base = { id: 'n', kind: 'DELIVERY_AVAILABLE', resourceId: 'd', createdAt: '2026-01-01T12:00:00Z', readAt: null };
test('notification presentation uses server content and availability', () => {
  assert.equal(notificationPresentation(base).title, 'Delivery task available');
  assert.equal(notificationPresentation({ ...base, content: { title: 'Custom title', description: 'Custom description' } }).title, 'Custom title');
  assert.equal(notificationPresentation({ ...base, availability: 'ALREADY_ASSIGNED' }).title, 'Delivery Already Assigned');
});
test('notification age handles invalid and future timestamps', () => {
  const now = Date.parse('2026-01-01T12:00:30Z');
  assert.equal(notificationAge('invalid', now), 'Time unavailable');
  assert.equal(notificationAge('2026-01-01T12:01:00Z', now), 'Just now');
  assert.equal(notificationAge('2026-01-01T11:58:30Z', now), '2 min ago');
  assert.equal(notificationDay('invalid', new Date(now)), 'Earlier');
});
