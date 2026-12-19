import assert from 'node:assert/strict';
import { test } from 'node:test';
import { protectToken, revealToken, tokenDigest, notificationPath } from '../src/notifications/push-security.js';
import { dispatchPush } from '../src/notifications/push.js';
import { env } from '../src/config/env.js';
import type { getPrisma } from '../src/database/client.js';

test('device tokens are authenticated encrypted values and reject tampering/wrong keys', () => {
  const token = 'synthetic-browser-registration-token';
  const protectedValue = protectToken(token, 'test-secret');
  assert.equal(revealToken(protectedValue, 'test-secret'), token);
  assert.ok(!protectedValue.includes(token));
  assert.notEqual(protectedValue, protectToken(token, 'test-secret'));
  assert.throws(() => revealToken(protectedValue, 'wrong-secret'));
  const altered = Buffer.from(protectedValue, 'base64'); altered[altered.length - 1] ^= 1;
  assert.throws(() => revealToken(altered.toString('base64'), 'test-secret'));
  assert.equal(tokenDigest(token).length, 64);
});
test('push deep links use existing role-authorized routes', () => {
  assert.equal(notificationPath('DONATION_AVAILABLE', 'id', 'ORPHANAGE'), '/orphanage/donations/id');
  assert.equal(notificationPath('DELIVERY_AVAILABLE', 'id', 'VOLUNTEER'), '/volunteer/tasks');
  assert.equal(notificationPath('delivery-updated', 'id', 'DONOR'), '/donor/deliveries/id');
  assert.equal(notificationPath('delivery-updated', 'id', 'VOLUNTEER'), '/volunteer/history/id');
});
test('push leases, current authorization, invalid-token removal and retry isolation', async () => {
  const previous = { enabled: env.FCM_ENABLED, secret: env.JWT_SECRET };
  env.FCM_ENABLED = true; env.JWT_SECRET = 'test-key-for-push';
  try {
    for (const scenario of ['success', 'leased', 'suspended', 'reassigned', 'invalid', 'failure'] as const) {
      let sent = 0, deleted = 0;
      const updates: Array<{ data: Record<string, unknown> }> = [];
      const device = { id: 'device', session_family_id: 'family', owner_id: scenario === 'reassigned' ? 'other' : 'donor', protected_token: protectToken('synthetic-token', env.JWT_SECRET), owner: { email: 'donor@example.com', role: 'DONOR', approval: scenario === 'suspended' ? 'SUSPENDED' : 'APPROVED', verified_at: new Date() } };
      const db = {
        $executeRaw: async () => 0,
        outbox: {
          findMany: async () => [{ id: 'job', destination: 'device', attempts: 0, payload: { notificationId: 'notification' } }],
          updateMany: async () => ({ count: scenario === 'leased' ? 0 : 1 }),
          update: async (value: { data: Record<string, unknown> }) => { updates.push(value); },
        },
        pushToken: { findUnique: async () => device, deleteMany: async () => { deleted++; } },
        session: { findFirst: async () => ({ id: 'active-session' }) },
        notification: { findUnique: async () => ({ id: 'notification', event_id: 'event', owner_id: 'donor', kind: 'delivery-updated', resource_id: 'delivery', event: { timestamp: new Date(), from_state: 'PICKED_UP', to_state: 'IN_TRANSIT' } }) },
        delivery: { findUnique: async () => ({ donation: { donor_id: 'donor' }, orphanage_id: 'recipient', volunteer_id: null }) },
      } as unknown as ReturnType<typeof getPrisma>;
      await dispatchPush({ db, send: async message => {
        sent++; assert.equal(message.token, 'synthetic-token');
        if (scenario === 'invalid') throw Object.assign(new Error(), { code: 'messaging/registration-token-not-registered' });
        if (scenario === 'failure') throw new Error('synthetic outage');
      } });
      assert.equal(sent, ['leased', 'suspended', 'reassigned'].includes(scenario) ? 0 : 1, scenario);
      assert.equal(deleted, scenario === 'invalid' ? 1 : 0, scenario);
      if (scenario === 'failure') { assert.equal(updates[0].data.last_error, 'PUSH_SEND_FAILED'); assert.ok(updates[0].data.next_attempt_at instanceof Date); }
      else if (scenario !== 'leased') assert.ok(updates[0].data.sent_at instanceof Date);
    }
  } finally { env.FCM_ENABLED = previous.enabled; env.JWT_SECRET = previous.secret; }
});
