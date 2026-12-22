import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';

// Explicit opt-in only. This test never creates a database/schema or runs migrations.
// It writes synthetic fixtures only to an empty, pre-migrated, explicitly named test database.
test('PostgreSQL requirement publication, FCFS, rollback, expiry and confirmed delivery', {
  skip: process.env.FG_REQUIREMENT_DB_TEST !== 'yes', timeout: 120000,
}, async () => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.FG_REQUIREMENT_DB_WRITES_APPROVED, 'yes');
  assert.ok(process.env.TEST_DATABASE_URL);
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Integration tests require a local database.');
  const name = decodeURIComponent(url.pathname.slice(1));
  assert.equal(name, process.env.TEST_DATABASE_NAME);
  assert.match(name, /^foodguard_[a-z0-9_]*test$/);
  assert.ok(!url.searchParams.has('schema') || url.searchParams.get('schema') === 'public');
  process.env.DATABASE_URL = url.toString();
  process.env.DIRECT_URL = url.toString();
  delete process.env.SHADOW_DATABASE_URL;
  process.env.FOOD_REQUIREMENTS_ENABLED = 'true';
  process.env.IOT_REQUIRED = 'false';
  process.env.SUPERVISED_DEMO = 'true';
  process.env.FCM_ENABLED = 'false';
  process.env.JWT_SECRET = 'test-only-requirement-integration-signing-secret';
  const admin = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10000 });
  await admin.connect();
  const preflight = await admin.query<{ name: string; users: number; requirements: boolean; urgent: boolean }>(`SELECT current_database() AS name,
    (SELECT count(*)::int FROM users) AS users, to_regclass('public.food_requirements') IS NOT NULL AS requirements,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='food_requirements' AND column_name='urgent') AS urgent`);
  try {
    assert.deepEqual(preflight.rows[0], { name, users: 0, requirements: true, urgent: true }, 'Use an empty database with both migrations already applied.');
    const security = await admin.query<{ rls: boolean; publicRevoked: boolean; apiRolesRevoked: boolean }>(`SELECT relrowsecurity AS rls,
      NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(relacl, acldefault('r', relowner))) WHERE grantee=0) AS "publicRevoked",
      NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
        AND has_table_privilege(oid, 'public.food_requirements', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS "apiRolesRevoked"
      FROM pg_class WHERE oid='public.food_requirements'::regclass`);
    assert.deepEqual(security.rows[0], { rls: true, publicRevoked: true, apiRolesRevoked: true });
  }
  catch (error) { await admin.end(); throw error; }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const target = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)) return Promise.reject(new Error('External network disabled for integration testing.'));
    return originalFetch(input, init);
  }) as typeof fetch;
  const { app } = await import('../src/app.js');
  const { getPrisma, disconnectDatabase, databasePoolStats } = await import('../src/database/client.js');
  const { signAccess } = await import('../src/auth/security.js');
  const { fulfilRequirementInTransaction } = await import('../src/allocation/requirements.js');
  const { expirePendingRequirements } = await import('../src/allocation/requirement-status.js');
  const { run } = await import('../src/deliveries/lifecycle.js');
  const { issueCode } = await import('../src/deliveries/receipts.js');
  const db = getPrisma();
  async function rollbackCleanup(error: unknown): Promise<never> { await admin.query('ROLLBACK'); throw error; }
  const roles = ['ORPHANAGE', 'DONOR', 'DONOR', 'VOLUNTEER', 'DONOR', 'ADMIN'] as const;
  const actors = roles.map(role => ({ id: randomUUID(), sessionId: randomUUID(), role, approval: 'APPROVED' as const, verified: true }));
  const [recipient, donorA, donorB, volunteer, distantDonor, administrator] = actors;
  const secondDevice = { ...donorA!, sessionId: randomUUID() };
  const actorIds = actors.map(actor => actor.id);
  let server: ReturnType<typeof app.listen> | undefined;
  const priorRule = await db.riskRule.findUnique({ where: { category_version: { category: 'BAKERY', version: 'MANUAL-DEMO-1' } } });
  try {
    await db.$transaction(async tx => {
      for (const actor of actors) {
        await tx.user.create({ data: { id: actor.id, email: `${actor.id}@example.invalid`, role: actor.role, approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } });
        const point = actor.id === distantDonor!.id ? { lng: 0, lat: 0 } : { lng: 77, lat: 12 };
        await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,service_point,available,address)
          VALUES (${actor.id}::uuid,${actor.role},'9000000000',ST_SetSRID(ST_MakePoint(${point.lng},${point.lat}),4326)::geography,true,'Synthetic address')`;
        await tx.session.create({ data: { id: actor.sessionId, user_id: actor.id, family_id: randomUUID(), refresh_digest: randomUUID(), last_seen_at: new Date(), expires_at: new Date(Date.now() + 3600000) } });
      }
      await tx.session.create({ data: { id: secondDevice.sessionId, user_id: secondDevice.id, family_id: randomUUID(), refresh_digest: randomUUID(), last_seen_at: new Date(), expires_at: new Date(Date.now() + 3600000) } });
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}/api/v1`;
    async function request(actor: typeof actors[number], path: string, method = 'GET', body?: unknown) {
      const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${signAccess(actor.id, actor.sessionId)}`, ...(body ? { 'Content-Type': 'application/json' } : {}), 'Idempotency-Key': randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: response.status === 204 ? null : await response.json() as { data?: unknown; nextCursor?: string | null } };
    }
    const requirement = { category: 'BAKERY', quantity: '5', unit: 'SERVING', description: 'Synthetic request', urgent: true, address: 'Synthetic destination', location: { lat: 12, lng: 77 }, requiredBy: new Date(Date.now() + 3600000).toISOString() };
    const created = await request(recipient!, '/food-requirements', 'POST', requirement);
    assert.equal(created.status, 201);
    const requirementId = (created.body!.data as { id: string }).id;
    const multiDevice = await Promise.all([request(donorA!, '/food-requirements'), request(secondDevice, '/food-requirements')]);
    assert.ok(multiDevice.every(result => result.status === 200));
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_URGENT', owner_id: { in: [donorA!.id, donorB!.id] } } }), 2);
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, owner_id: distantDonor!.id } }), 0);
    const farView = await request(distantDonor!, `/food-requirements?id=${requirementId}`);
    assert.deepEqual(farView.body!.data, []);
    const adminView = await request(administrator!, '/admin/requests?source=requirements&status=PENDING');
    assert.equal(adminView.status, 200);
    assert.ok((adminView.body!.data as Array<{ id: string }>).some(row => row.id === requirementId));
    const edited = await request(recipient!, `/food-requirements/${requirementId}`, 'PATCH', { ...requirement, description: 'Updated synthetic request' });
    assert.equal(edited.status, 204);
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_URGENT', owner_id: donorA!.id } }), 2);
    const input = { category: 'BAKERY' as const, quantity: '5', unit: 'SERVING' as const, description: 'Fresh bread', preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 1800000).toISOString(), pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Synthetic pickup' };
    await assert.rejects(db.$transaction(async tx => { await fulfilRequirementInTransaction(tx, donorA!, requirementId, input, randomUUID()); throw new Error('rollback fixture'); }), /rollback fixture/);
    assert.equal(await db.donation.count({ where: { donor_id: { in: [donorA!.id, donorB!.id] } } }), 0);
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_ACCEPTED' } }), 0);
    const race = await Promise.all([request(donorA!, `/food-requirements/${requirementId}/fulfil`, 'POST', input), request(donorB!, `/food-requirements/${requirementId}/fulfil`, 'POST', input)]);
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
    const winner = race.find(r => r.status === 201)!.body!.data as { donationId: string; reservationId: string; deliveryId: string };
    assert.equal(await db.donation.count({ where: { donor_id: { in: [donorA!.id, donorB!.id] } } }), 1);
    assert.equal(await db.foodRequest.count({ where: { orphanage_id: recipient!.id } }), 1);
    assert.equal(await db.delivery.count({ where: { orphanage_id: recipient!.id } }), 1);
    const winnerId = race[0]!.status === 201 ? donorA!.id : donorB!.id;
    const otherDonorId = race[0]!.status === 201 ? donorB!.id : donorA!.id;
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_ACCEPTED', owner_id: recipient!.id } }), 1);
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU', owner_id: winnerId } }), 1);
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_UNAVAILABLE', owner_id: otherDonorId } }), 1);
    assert.equal(await db.notification.count({ where: { resource_id: requirementId, kind: 'FOOD_REQUIREMENT_UNAVAILABLE', owner_id: winnerId } }), 0);
    const loser = race[0]!.status === 409 ? donorA! : donorB!;
    const unavailable = await request(loser, `/food-requirements?id=${requirementId}`);
    assert.equal(unavailable.status, 200);
    assert.equal((unavailable.body!.data as Array<{ status: string }>)[0]?.status, 'ACCEPTED');
    const snapshot = await db.$queryRaw<Array<{ matches: boolean }>>`SELECT destination_address='Synthetic destination' AND ST_DWithin(destination_point,ST_SetSRID(ST_MakePoint(77,12),4326)::geography,1) AS matches FROM deliveries WHERE id=${winner.deliveryId}::uuid`;
    assert.equal(snapshot[0]?.matches, true);
    const trace = () => randomUUID();
    await run(volunteer!, winner.deliveryId, { action: 'claim', body: {} }, trace());
    await run(volunteer!, winner.deliveryId, { action: 'heading', body: {} }, trace());
    await run(volunteer!, winner.deliveryId, { action: 'pickup', body: { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true } }, trace());
    await run(volunteer!, winner.deliveryId, { action: 'transit', body: {} }, trace());
    assert.equal((await db.foodRequirement.findUniqueOrThrow({ where: { id: requirementId } })).status, 'IN_PROGRESS');
    const progressNotifications = await db.notification.count({ where: { resource_id: winner.deliveryId, owner_id: recipient!.id } });
    assert.ok(progressNotifications >= 3);
    const challenge = await issueCode(recipient!, winner.deliveryId, trace(), { manualSafetyConfirmed: true, inspection: 'Food inspected' });
    assert.ok(challenge.deliveryCode);
    const invalidOtp = challenge.deliveryCode === '000000' ? '000001' : '000000';
    await assert.rejects(run(volunteer!, winner.deliveryId, { action: 'volunteer-receipt', body: { quantity: '5', unit: 'SERVING', inspection: 'Food inspected', manualSafetyConfirmed: true, otp: invalidOtp } }, trace()), (error: unknown) => error instanceof Error && 'code' in error && error.code === 'INVALID_OTP');
    assert.equal((await db.foodRequirement.findUniqueOrThrow({ where: { id: requirementId } })).status, 'IN_PROGRESS');
    await run(volunteer!, winner.deliveryId, { action: 'volunteer-receipt', body: { quantity: '5', unit: 'SERVING', inspection: 'Food inspected', manualSafetyConfirmed: true, otp: challenge.deliveryCode } }, trace());
    assert.equal((await db.foodRequirement.findUniqueOrThrow({ where: { id: requirementId } })).status, 'FULFILLED');
    assert.ok(await db.notification.count({ where: { resource_id: winner.deliveryId, owner_id: recipient!.id } }) > progressNotifications);
    const reopened = await request(recipient!, '/food-requirements', 'POST', requirement);
    const reopenedId = (reopened.body!.data as { id: string }).id;
    const newDelivery = await request(donorA!, `/food-requirements/${reopenedId}/fulfil`, 'POST', input);
    const reopenedDelivery = (newDelivery.body!.data as { deliveryId: string }).deliveryId;
    await run(volunteer!, reopenedDelivery, { action: 'claim', body: {} }, trace());
    await run(volunteer!, reopenedDelivery, { action: 'heading', body: {} }, trace());
    await run(volunteer!, reopenedDelivery, { action: 'pickup', body: { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true } }, trace());
    await run(recipient!, reopenedDelivery, { action: 'reject', body: { quantity: '5', unit: 'SERVING', inspection: 'Food inspected', reason: 'Packaging unsafe', disposalOutcome: 'Safely disposed' } }, trace());
    const reopenedRow = await db.foodRequirement.findUniqueOrThrow({ where: { id: reopenedId } });
    assert.equal(reopenedRow.status, 'PENDING'); assert.equal(reopenedRow.reservation_id, null);
    assert.equal(await db.notification.count({ where: { resource_id: reopenedId, kind: 'FOOD_REQUIREMENT_URGENT', owner_id: donorA!.id } }), 2);
    const cancelled = await request(recipient!, '/food-requirements', 'POST', requirement);
    const cancelledId = (cancelled.body!.data as { id: string }).id;
    assert.equal((await request(recipient!, `/food-requirements/${cancelledId}/cancel`, 'POST', {})).status, 204);
    assert.equal((await db.foodRequirement.findUniqueOrThrow({ where: { id: cancelledId } })).status, 'CANCELLED');
    assert.equal(await db.notification.count({ where: { resource_id: cancelledId, owner_id: donorA!.id, kind: 'FOOD_REQUIREMENT_CANCELLED' } }), 1);
    const expired = await request(recipient!, '/food-requirements', 'POST', requirement);
    const expiredId = (expired.body!.data as { id: string }).id;
    await db.foodRequirement.update({ where: { id: expiredId }, data: { required_by: new Date(Date.now() - 1000) } });
    await db.$transaction(tx => expirePendingRequirements(tx, trace()));
    assert.equal((await db.foodRequirement.findUniqueOrThrow({ where: { id: expiredId } })).status, 'EXPIRED');
    assert.equal(await db.notification.count({ where: { resource_id: expiredId, owner_id: donorA!.id, kind: 'FOOD_REQUIREMENT_EXPIRED' } }), 1);
    await db.$executeRaw`INSERT INTO food_requirements(orphanage_id,category,quantity,unit,description,urgent,location,address,required_by)
      SELECT ${recipient!.id}::uuid,'BAKERY',5,'SERVING','pagination fixture',n%2=0,ST_SetSRID(ST_MakePoint(77,12),4326)::geography,'Synthetic destination',clock_timestamp()+n*interval '1 minute' FROM generate_series(1,30) n`;
    const seen = new Set<string>(); const sorted: Array<{ urgent: boolean; requiredBy: string }> = []; let cursor: string | null = null;
    do {
      const page = await request(donorA!, `/food-requirements?search=pagination%20fixture&sort=priority&limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      assert.equal(page.status, 200);
      for (const row of page.body!.data as Array<{ id: string; urgent: boolean; requiredBy: string }>) { assert.ok(!seen.has(row.id)); seen.add(row.id); sorted.push(row); }
      cursor = page.body!.nextCursor ?? null;
    } while (cursor);
    assert.equal(seen.size, 30);
    assert.deepEqual(sorted.map(row => row.urgent), [...Array(15).fill(true), ...Array(15).fill(false)]);
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.urgent === sorted[i-1]!.urgent) assert.ok(Date.parse(sorted[i-1]!.requiredBy) <= Date.parse(sorted[i]!.requiredBy));
    let peakConnections = 0, peakWaiting = 0;
    const sampler = setInterval(() => { const pool = databasePoolStats(); peakConnections = Math.max(peakConnections, pool.total); peakWaiting = Math.max(peakWaiting, pool.waiting); }, 2);
    const start = performance.now();
    try {
      const concurrent = await Promise.all(Array.from({ length: 8 }, () => request(donorA!, '/food-requirements?search=pagination%20fixture&limit=10')));
      assert.ok(concurrent.every(result => result.status === 200));
    } finally { clearInterval(sampler); }
    const elapsedMs = Math.round(performance.now() - start);
    const finalPool = databasePoolStats();
    assert.equal(finalPool.waiting, 0); assert.ok(peakConnections <= 10);
    console.log(JSON.stringify({ localConcurrentRequests: 8, elapsedMs, peakConnections, peakWaiting, finalWaiting: finalPool.waiting }));
    const { env } = await import('../src/config/env.js');
    env.FOOD_REQUIREMENTS_ENABLED = false;
    let baselineApp: typeof app;
    try { const path = '../src/app.js?requirements-disabled-baseline'; baselineApp = (await import(path)).app as typeof app; }
    finally { env.FOOD_REQUIREMENTS_ENABLED = true; }
    const baselineServer = baselineApp.listen(0, '127.0.0.1');
    await once(baselineServer, 'listening');
    try {
      const baselineAddress = baselineServer.address(); assert.ok(baselineAddress && typeof baselineAddress !== 'string');
      const baselineBase = `http://127.0.0.1:${baselineAddress.port}/api/v1`;
      const token = signAccess(donorA!.id, donorA!.sessionId);
      const measure = async (root: string) => {
        const started = performance.now();
        const response = await fetch(root + '/donations', { headers: { Authorization: `Bearer ${token}` } });
        assert.equal(response.status, 200); await response.arrayBuffer();
        return performance.now() - started;
      };
      await measure(baselineBase); await measure(base);
      const disabled: number[] = [], enabled: number[] = [];
      for (let i = 0; i < 10; i++) { disabled.push(await measure(baselineBase)); enabled.push(await measure(base)); }
      const median = (samples: number[]) => Math.round(samples.sort((a, b) => a-b)[Math.floor(samples.length / 2)]!);
      console.log(JSON.stringify({ donationListSamples: 10, gateDisabledMedianMs: median(disabled), gateEnabledMedianMs: median(enabled) }));
      assert.equal((await fetch(baselineBase + '/food-requirements', { headers: { Authorization: `Bearer ${token}` } })).status, 404);
    } finally { await new Promise<void>(resolve => baselineServer.close(() => resolve())); }
    assert.equal((await fetch(`${base}/notifications`)).status, 401);
    const ordinary = await request(donorA!, '/donations', 'POST', input);
    assert.equal(ordinary.status, 201);
    const ordinaryId = (ordinary.body!.data as { id: string }).id;
    const discovery = await request(recipient!, '/donations?category=BAKERY');
    assert.equal(discovery.status, 200);
    assert.ok((discovery.body!.data as Array<{ id: string }>).some(row => row.id === ordinaryId));
    const reserved = await request(recipient!, `/donations/${ordinaryId}/requests`, 'POST', {});
    assert.equal(reserved.status, 201);
    assert.equal((reserved.body!.data as { status: string }).status, 'ACCEPTED');
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    const reqs = await admin.query<{ id: string }>('SELECT id FROM food_requirements WHERE orphanage_id=$1', [recipient!.id]);
    const donations = await admin.query<{ id: string }>('SELECT id FROM donations WHERE donor_id=ANY($1::uuid[])', [actorIds]);
    const reservations = await admin.query<{ id: string }>('SELECT id FROM food_requests WHERE orphanage_id=$1', [recipient!.id]);
    const deliveries = await admin.query<{ id: string }>('SELECT id FROM deliveries WHERE orphanage_id=$1', [recipient!.id]);
    const ids = [...reqs.rows, ...donations.rows, ...reservations.rows, ...deliveries.rows].map(row => row.id);
    await admin.query('BEGIN');
    try {
      const events = await admin.query<{ id: string }>('SELECT id FROM audit_logs WHERE actor_id=ANY($1::uuid[]) OR entity_id=ANY($2::uuid[])', [actorIds, ids]);
      const eventIds = events.rows.map(row => row.id);
      await admin.query('DELETE FROM notifications WHERE owner_id=ANY($1::uuid[]) OR event_id=ANY($2::uuid[])', [actorIds, eventIds]);
      await admin.query('DELETE FROM outbox WHERE event_id=ANY($1::uuid[])', [eventIds]);
      await admin.query('DELETE FROM idempotency_keys WHERE actor_id=ANY($1::uuid[])', [actorIds]);
      await admin.query('DELETE FROM receipt_challenges WHERE delivery_id=ANY($1::uuid[])', [deliveries.rows.map(row => row.id)]);
      await admin.query('DELETE FROM waste_records WHERE delivery_id=ANY($1::uuid[])', [deliveries.rows.map(row => row.id)]);
      await admin.query('DELETE FROM food_requirements WHERE orphanage_id=$1', [recipient!.id]);
      await admin.query('DELETE FROM deliveries WHERE orphanage_id=$1', [recipient!.id]);
      await admin.query('DELETE FROM food_requests WHERE orphanage_id=$1', [recipient!.id]);
      await admin.query('DELETE FROM donations WHERE donor_id=ANY($1::uuid[])', [actorIds]);
      await admin.query('DELETE FROM audit_logs WHERE id=ANY($1::uuid[])', [eventIds]);
      await admin.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [actorIds]);
      await admin.query('DELETE FROM profiles WHERE user_id=ANY($1::uuid[])', [actorIds]);
      await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [actorIds]);
      if (!priorRule) await admin.query(`DELETE FROM risk_rules WHERE category='BAKERY' AND version='MANUAL-DEMO-1'`);
      await admin.query('COMMIT');
    } catch (error) { await rollbackCleanup(error); }
    finally { globalThis.fetch = originalFetch; await disconnectDatabase(); await admin.end(); }
  }
});
