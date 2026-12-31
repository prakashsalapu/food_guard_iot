import assert from 'node:assert/strict';
import { test } from 'node:test';
import { protectToken, revealToken, tokenDigest, notificationPath } from '../src/notifications/push-security.js';
import { androidPushConfig, dispatchPush, pushCopy, requirementPushMessage, startPush } from '../src/notifications/push.js';
import { workflowEvents } from '../src/donations/repository.js';
import { env } from '../src/config/env.js';
import type { getPrisma } from '../src/database/client.js';

test('Android headless envelope prevents Expo background auto-display and preserves payload', () => {
  const data = { eventId: 'event', ownerId: 'owner', title: 'FoodGuard update', body: 'Your food is on its way.' };
  const android = androidPushConfig(data);
  assert.equal(android.priority, 'high');
  assert.equal(android.ttl, 3600000);
  assert.deepEqual(Object.keys(android.data!), ['body']);
  assert.deepEqual(JSON.parse(android.data!.body), data);
  assert.equal(data.title, 'FoodGuard update', 'common Web payload remains unchanged');
});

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
  assert.equal(notificationPath('FOOD_REQUIREMENT_AVAILABLE', 'id', 'DONOR'), '/donor/requests?requirement=id');
  assert.equal(notificationPath('FOOD_REQUIREMENT_ACCEPTED', 'id', 'ORPHANAGE'), '/orphanage/requests?requirement=id');
});
test('committed workflows wake push promptly and coalesce concurrent wakes', async () => {
  const previous = env.FCM_ENABLED;
  env.FCM_ENABLED = true;
  let calls = 0;
  let release!: () => void;
  const stop = startPush(() => { throw new Error('Unexpected dispatch error'); }, () => {
    calls++;
    return calls === 1 ? new Promise<void>(resolve => { release = resolve; }) : Promise.resolve();
  });
  try {
    workflowEvents.emit('committed');
    assert.equal(calls, 0);
    workflowEvents.emit('requirement-committed');
    workflowEvents.emit('requirement-committed');
    assert.equal(calls, 1);
    release();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls, 2);
    await stop();
    workflowEvents.emit('requirement-committed');
    assert.equal(calls, 2);
  } finally { await stop(); env.FCM_ENABLED = previous; }
});
test('requirement pushes require the inbox owner and current nearby eligibility for discovery', async () => {
  const previous = { enabled: env.FCM_ENABLED, secret: env.JWT_SECRET };
  env.FCM_ENABLED = true; env.JWT_SECRET = 'test-key-for-push';
  try {
    for (const scenario of ['eligible', 'urgent', 'out-of-range', 'wrong-owner', 'wrong-role', 'accepted', 'unavailable', 'orphanage-accepted', 'wrong-accepted-role', 'not-participant', 'unavailable-winner'] as const) {
      let sent = 0; let checked = '';
      const role = scenario === 'wrong-role' ? 'VOLUNTEER' : scenario === 'orphanage-accepted' || scenario === 'wrong-accepted-role' ? 'ORPHANAGE' : 'DONOR';
      const device = { id: 'device', session_family_id: 'family', owner_id: scenario === 'wrong-owner' ? 'other' : 'donor', protected_token: protectToken('synthetic-token', env.JWT_SECRET), owner: { email: 'donor@example.com', role, approval: 'APPROVED', verified_at: new Date() } };
      const db = {
        $executeRaw: async () => 0,
        $queryRaw: async (query: TemplateStringsArray) => { checked = query.join('?'); return ['out-of-range', 'not-participant', 'unavailable-winner'].includes(scenario) ? [] : [{ id: 'requirement' }]; },
        outbox: { findMany: async () => [{ id: 'job', destination: 'device', attempts: 0, payload: { notificationId: 'notification' } }], updateMany: async () => ({ count: 1 }), update: async () => ({}) },
        pushToken: { findUnique: async () => device }, session: { findFirst: async () => ({ id: 'active' }) },
        notification: { findUnique: async () => ({ id: 'notification', event_id: 'event', owner_id: 'donor', kind: ['accepted', 'wrong-accepted-role', 'not-participant'].includes(scenario) ? 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU' : scenario === 'orphanage-accepted' ? 'FOOD_REQUIREMENT_ACCEPTED' : ['unavailable', 'unavailable-winner'].includes(scenario) ? 'FOOD_REQUIREMENT_UNAVAILABLE' : scenario === 'urgent' ? 'FOOD_REQUIREMENT_URGENT' : 'FOOD_REQUIREMENT_AVAILABLE', resource_id: 'requirement', event: { timestamp: new Date(), from_state: null, to_state: 'PENDING' } }) },
      } as unknown as ReturnType<typeof getPrisma>;
      await dispatchPush({ db, send: async message => { sent++; assert.match(message.data!.path, /^\/(donor|orphanage)\/requests\?requirement=/); if (scenario === 'urgent') assert.equal(message.webpush?.headers?.Urgency, 'high'); if (scenario === 'accepted') assert.equal(message.data!.title, 'You have successfully accepted the food request.'); if (scenario === 'unavailable') assert.equal(message.data!.title, 'This food request is no longer available.'); if (scenario === 'orphanage-accepted') assert.equal(message.data!.body, 'Your food request has been accepted.'); } });
      assert.equal(sent, ['eligible', 'urgent', 'accepted', 'unavailable', 'orphanage-accepted'].includes(scenario) ? 1 : 0, scenario);
      if (scenario === 'eligible' || scenario === 'urgent') { assert.match(checked, /ST_DWithin/); assert.match(checked, /required_by>clock_timestamp/); }
    }
  } finally { env.FCM_ENABLED = previous.enabled; env.JWT_SECRET = previous.secret; }
});
test('requirement message templates do not cross recipient roles', () => {
  assert.equal(requirementPushMessage('FOOD_REQUIREMENT_ACCEPTED', 'DONOR'), undefined);
  assert.equal(requirementPushMessage('FOOD_REQUIREMENT_ACCEPTED_BY_YOU', 'ORPHANAGE'), undefined);
  assert.equal(requirementPushMessage('FOOD_REQUIREMENT_UNAVAILABLE', 'VOLUNTEER'), undefined);
  assert.equal(requirementPushMessage('DELIVERY_RECEIPT_CONFIRMED', 'ORPHANAGE'), undefined);
});
test('push copy uses verified delivery state and optional authorized actor name', () => {
  assert.equal(pushCopy('delivery-updated', 'DONOR', 'HEADING_TO_PICKUP', 'Ravi')?.title, 'Volunteer Ravi is heading to your pickup location');
  assert.equal(pushCopy('delivery-updated', 'VOLUNTEER', 'HEADING_TO_PICKUP', 'Ravi')?.title, 'Head to the pickup location');
  assert.equal(pushCopy('delivery-updated', 'ORPHANAGE', 'IN_TRANSIT')?.title, 'Your food is on its way!');
  assert.equal(pushCopy('delivery-updated', 'DONOR', 'ASSIGNED', 'Ravi')?.title, 'Volunteer Ravi accepted the delivery');
  assert.equal(pushCopy('delivery-updated', 'DONOR', 'HOLD')?.title, 'Delivery paused for a safety review');
  assert.equal(pushCopy('FOOD_REQUIREMENT_ACCEPTED', 'ORPHANAGE', 'ACCEPTED', 'Bhanu')?.title, 'Donor Bhanu has accepted your food request');
  assert.equal(pushCopy('FOOD_REQUIREMENT_ACCEPTED', 'DONOR', 'ACCEPTED', 'Bhanu'), undefined);
});
test('accepted-request push names the actor only when they match the accepted donor', async () => {
  const previous = { enabled: env.FCM_ENABLED, secret: env.JWT_SECRET };
  env.FCM_ENABLED = true; env.JWT_SECRET = 'test-key-for-push';
  try {
    for (const matchesDonor of [true, false]) {
      let title = '';
      const db = {
        $executeRaw: async () => 0,
        $queryRaw: async () => [{ id: 'requirement', donor_id: matchesDonor ? 'actor' : 'other' }],
        outbox: { findMany: async () => [{ id: 'job', destination: 'device', attempts: 0, payload: { notificationId: 'notification' } }], updateMany: async () => ({ count: 1 }), update: async () => ({}) },
        pushToken: { findUnique: async () => ({ owner_id: 'recipient', session_family_id: 'family', protected_token: protectToken('synthetic-token', env.JWT_SECRET!), owner: { email: 'recipient@example.com', role: 'ORPHANAGE', approval: 'APPROVED', verified_at: new Date() } }) },
        session: { findFirst: async () => ({ id: 'session' }) },
        notification: { findUnique: async () => ({ id: 'notification', event_id: 'event', owner_id: 'recipient', kind: 'FOOD_REQUIREMENT_ACCEPTED', resource_id: 'requirement', event: { timestamp: new Date(), from_state: 'PENDING', to_state: 'ACCEPTED', actor_id: 'actor', actor: { profile: { display_name: 'Bhanu' } } } }) },
      } as unknown as ReturnType<typeof getPrisma>;
      await dispatchPush({ db, send: async message => { title = message.data!.title; } });
      assert.equal(title, matchesDonor ? 'Donor Bhanu has accepted your food request' : 'FoodGuard');
    }
  } finally { env.FCM_ENABLED = previous.enabled; env.JWT_SECRET = previous.secret; }
});
test('receipt pushes target only the assigned donor or volunteer device', async () => {
  const previous = { enabled: env.FCM_ENABLED, secret: env.JWT_SECRET };
  env.FCM_ENABLED = true; env.JWT_SECRET = 'test-key-for-push';
  try {
    for (const [role, owner, expected] of [['DONOR', 'donor', 1], ['VOLUNTEER', 'volunteer', 1], ['VOLUNTEER', 'other', 0], ['ORPHANAGE', 'orphanage', 0]] as const) {
      let sent = 0;
      const db = {
        $executeRaw: async () => 0,
        outbox: { findMany: async () => [{ id: 'job', destination: 'device', attempts: 0, payload: { notificationId: 'notification' } }], updateMany: async () => ({ count: 1 }), update: async () => ({}) },
        pushToken: { findUnique: async () => ({ owner_id: owner, session_family_id: 'family', protected_token: protectToken('synthetic-token', env.JWT_SECRET!), owner: { email: 'person@example.com', role, approval: 'APPROVED', verified_at: new Date() } }) },
        session: { findFirst: async () => ({ id: 'session' }) },
        notification: { findUnique: async () => ({ id: 'notification', event_id: 'event', owner_id: owner, kind: 'DELIVERY_RECEIPT_CONFIRMED', resource_id: 'delivery', event: { timestamp: new Date(), from_state: 'IN_TRANSIT', to_state: 'DELIVERED' } }) },
        delivery: { findUnique: async () => ({ donation: { donor_id: 'donor' }, orphanage_id: 'orphanage', volunteer_id: 'volunteer' }) },
      } as unknown as ReturnType<typeof getPrisma>;
      await dispatchPush({ db, send: async message => { sent++; assert.equal(message.data!.body, 'The orphanage has confirmed receipt of the delivery.'); } });
      assert.equal(sent, expected, role + ':' + owner);
    }
  } finally { env.FCM_ENABLED = previous.enabled; env.JWT_SECRET = previous.secret; }
});
test('push uses authorized batched delivery context without per-notification enrichment queries', async () => {
  const previous = { enabled: env.FCM_ENABLED, secret: env.JWT_SECRET };
  env.FCM_ENABLED = true; env.JWT_SECRET = 'test-key-for-push';
  try {
    const id = '10000000-0000-4000-8000-000000000001'; let queries = 0; let body = '';
    const db = {
      $executeRaw: async () => 0,
      $queryRaw: async () => { queries++; return [{ id, context: { organizationName: 'Community Home', category: 'BAKERY', quantity: '5', unit: 'SERVING' } }]; },
      outbox: { findMany: async () => [{ id, destination: 'device', attempts: 0, payload: { notificationId: 'notification' } }], updateMany: async () => ({ count: 1 }), update: async () => ({}) },
      pushToken: { findUnique: async () => ({ owner_id: 'donor', session_family_id: 'family', protected_token: protectToken('synthetic-token', env.JWT_SECRET!), owner: { email: 'donor@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date() } }) },
      session: { findFirst: async () => ({ id: 'session' }) },
      notification: { findUnique: async () => ({ id: 'notification', event_id: 'event', owner_id: 'donor', kind: 'delivery-updated', resource_id: 'delivery', event: { timestamp: new Date(), from_state: 'PICKED_UP', to_state: 'IN_TRANSIT' } }) },
      delivery: { findUnique: async () => ({ donation: { donor_id: 'donor', category: 'BAKERY', quantity: '5', unit: 'SERVING' }, orphanage_id: 'recipient', volunteer_id: 'volunteer' }) },
    } as unknown as ReturnType<typeof getPrisma>;
    await dispatchPush({ db, send: async message => { body = message.data!.body; } });
    assert.equal(queries, 1);
    assert.equal(body, 'The delivery is on its way to Orphanage Community Home.');
  } finally { env.FCM_ENABLED = previous.enabled; env.JWT_SECRET = previous.secret; }
});
test('push leases, current authorization, invalid-token removal and retry isolation', async () => {
  const previous = { enabled: env.FCM_ENABLED, secret: env.JWT_SECRET };
  env.FCM_ENABLED = true; env.JWT_SECRET = 'test-key-for-push';
  try {
    for (const scenario of ['success', 'leased', 'suspended', 'reassigned', 'wrong-participant-role', 'invalid', 'failure'] as const) {
      let sent = 0, deleted = 0;
      const updates: Array<{ data: Record<string, unknown> }> = [];
      const device = { id: 'device', session_family_id: 'family', owner_id: scenario === 'reassigned' ? 'other' : 'donor', protected_token: protectToken('synthetic-token', env.JWT_SECRET), owner: { email: 'donor@example.com', role: scenario === 'wrong-participant-role' ? 'ORPHANAGE' : 'DONOR', approval: scenario === 'suspended' ? 'SUSPENDED' : 'APPROVED', verified_at: new Date() } };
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
      assert.equal(sent, ['leased', 'suspended', 'reassigned', 'wrong-participant-role'].includes(scenario) ? 0 : 1, scenario);
      assert.equal(deleted, scenario === 'invalid' ? 1 : 0, scenario);
      if (scenario === 'failure') { assert.equal(updates[0].data.last_error, 'PUSH_SEND_FAILED'); assert.ok(updates[0].data.next_attempt_at instanceof Date); }
      else if (scenario !== 'leased') assert.ok(updates[0].data.sent_at instanceof Date);
    }
  } finally { env.FCM_ENABLED = previous.enabled; env.JWT_SECRET = previous.secret; }
});
