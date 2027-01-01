import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAppearance, resolveDark, soundEventIsEligible, notificationTone } from '../src/lib/preferences.ts';
test('appearance preferences restore safely and system follows the device', () => {
  assert.equal(parseAppearance(null), 'system'); assert.equal(parseAppearance('bad'), 'system'); assert.equal(parseAppearance('dark'), 'dark');
  assert.equal(resolveDark('system', 'dark'), true); assert.equal(resolveDark('system', 'light'), false); assert.equal(resolveDark('light', 'dark'), false); assert.equal(resolveDark('dark', 'light'), true);
});
test('notification sound only accepts fresh events for the current owner', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  const event = { ownerId: 'owner', eventId: 'event', createdAt: new Date(now).toISOString() };
  assert.equal(soundEventIsEligible(event, 'owner', now, now), true);
  assert.equal(soundEventIsEligible(event, 'other', now, now), false);
  assert.equal(soundEventIsEligible({ ...event, eventId: '' }, 'owner', now, now), false);
  assert.equal(soundEventIsEligible({ ...event, createdAt: 'invalid' }, 'owner', now, now), false);
  assert.equal(soundEventIsEligible({ ...event, createdAt: new Date(now - 6000).toISOString() }, 'owner', now, now), false);
  assert.equal(soundEventIsEligible(event, 'owner', now - 120000, now + 60001), false);
});

test('critical safety events retain their distinct warning tone', () => {
  assert.equal(notificationTone('CRITICAL'), 'critical');
  assert.equal(notificationTone('NORMAL'), 'normal');
  assert.equal(notificationTone(undefined), 'normal');
});
