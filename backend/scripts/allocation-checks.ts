import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Principal } from '../src/auth/middleware.js';

type Account = { id: string; token: string };
export async function checkAllocations(
  base: string,
  sql: pg.Client,
  make: (
    role: Principal['role'],
    approval?: Principal['approval'],
    verified?: boolean,
  ) => Promise<Account>,
) {
  const donor = await make('DONOR'),
    other = await make('DONOR'),
    org = await make('ORPHANAGE'),
    rival = await make('ORPHANAGE');
  const admin = await make('ADMIN'),
    pending = await make('ORPHANAGE', 'PENDING'),
    unverified = await make('ORPHANAGE', 'APPROVED', false),
    unverifiedPending = await make('ORPHANAGE', 'PENDING', false),
    suspended = await make('ORPHANAGE', 'SUSPENDED');
  async function api<T>(
    path: string,
    as: Account | undefined,
    method = 'GET',
    body?: unknown,
    key?: string,
  ) {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(as ? { Authorization: 'Bearer ' + as.token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: res.status,
      ...((await res.json()) as {
        data: T;
        code?: string;
        nextCursor?: string;
      }),
    };
  }
  type Row = {
    id: string;
    distanceM: number;
    pickupAddress?: string;
    pickupPoint?: unknown;
  };
  type Result = { requestId: string; deliveryId: string; status: string };
  async function lot(lng: number) {
    const r = await api<Row>('/donations', donor, 'POST', {
      category: 'SNACKS_BAKERY',
      description: 'Fixture',
      unit: 'KG',
      quantity: '5.500',
      allergens: ['UNKNOWN'],
      storageHistory: 'Declared',
      preparedAt: new Date(Date.now() - 86400000).toISOString(),
      useBy: new Date(Date.now() + 86400000).toISOString(),
      pickupPoint: { lat: 12, lng },
      pickupAddress: 'Private fixture pickup',
    });
    assert.equal(r.status, 201);
    return r.data.id;
  }
  for (const a of [org, rival])
    await sql.query(
      "INSERT INTO capacities(orphanage_id,unit,maximum) VALUES ($1,'KG',5.5)",
      [a.id],
    );
  const near = await lot(77),
    mid = await lot(77.01),
    far = await lot(78),
    expired = await lot(77);
  await sql.query(
    "UPDATE donations SET use_by=clock_timestamp()-interval '1 minute' WHERE id=$1",
    [expired],
  );
  const query =
    '/donations?category=SNACKS_BAKERY&unit=KG&minQuantity=5&maxQuantity=6&lat=12&lng=77&radiusM=5000&limit=1';
  const page = await api<Row[]>(query, org);
  assert.deepEqual(
    (await api<Row[]>(query.replace('lng=77', 'lng=77.01'), org)).data,
    [],
  );
  assert.equal(page.status, 200);
  assert.equal(page.data[0]?.id, near);
  assert.ok(page.nextCursor);
  assert.deepEqual(
    (await api<Row[]>(query + '&cursor=' + page.nextCursor, org)).data.map(
      (r) => r.id,
    ),
    [mid],
  );
  assert.deepEqual(
    (await api<Row[]>('/donations?radiusM=100&category=SNACKS_BAKERY', org)).data.map(
      (r) => r.id,
    ),
    [near],
  );
  for (const path of [
    '/donations?lat=bad',
    '/donations?lat=91&lng=0',
    '/donations?radiusM=-1',
    '/donations?cursor=bad',
  ])
    assert.equal((await api(path, org)).status, 400);
  const detail = await api<Row>('/donations/' + near, org);
  const boundary = await lot(77);
  // ST_Project uses geography metres, independently of the application's distance query.
  for (const [metres, visible] of [
    [4999.99, true],
    [5000.01, false],
  ] as const) {
    await sql.query(
      'UPDATE donations SET pickup_point=ST_Project(ST_SetSRID(ST_MakePoint(77,12),4326)::geography,$1::float8,0) WHERE id=$2',
      [metres, boundary],
    );
    assert.equal(
      (await api('/donations/' + boundary, org)).status,
      visible ? 200 : 403,
    );
  }
  await sql.query("UPDATE donations SET status='CANCELLED' WHERE id=$1", [
    boundary,
  ]);
  assert.equal(detail.data.pickupAddress, undefined);
  assert.equal(detail.data.pickupPoint, undefined);
  // Match the existing policy: verified public participants need no admin
  // approval, and operator-approved accounts remain operational. Preserve both
  // denial cases rather than treating a verified pending account as blocked.
  for (const [who, expected] of [[undefined, 401], [pending, 200], [unverified, 200], [unverifiedPending, 403], [suspended, 401]] as const)
    assert.equal((await api(query, who)).status, expected);
  const reserve = (
    id: string,
    actor: Account,
    key: string = randomUUID(),
    body: unknown = {},
  ) => api<Result>('/donations/' + id + '/requests', actor, 'POST', body, key);
  assert.equal((await reserve(boundary, org)).status, 409);
  assert.equal((await reserve(far, org)).status, 403);
  assert.equal((await reserve(expired, org)).code, 'EXPIRED');
  assert.equal(
    (await reserve(near, org, randomUUID(), { quantity: '1' })).status,
    400,
  );
  assert.equal(
    (await api('/donations/' + near + '/requests', org, 'POST', {})).status,
    400,
  );
  const rollback = await sql.query(
    "SELECT (SELECT count(*) FROM food_requests WHERE donation_id=$1)::int AS requests,(SELECT reserved::text FROM capacities WHERE orphanage_id=$2 AND unit='KG') AS reserved,(SELECT count(*) FROM idempotency_keys WHERE actor_id=$2)::int AS keys",
    [expired, org.id],
  );
  assert.deepEqual(rollback.rows[0], {
    requests: 0,
    reserved: '0.000',
    keys: 0,
  });
  const attempts = Array.from({ length: 20 }, (_, i) => ({
    actor: i % 2 ? org : rival,
    key: randomUUID(),
  }));
  const raced = await Promise.all(
    attempts.map((a) => reserve(near, a.actor, a.key)),
  );
  assert.equal(
    raced.filter((r) => r.status === 201).length,
    1,
    JSON.stringify(raced.map((r) => r.status)),
  );
  assert.equal(raced.filter((r) => r.status === 409).length, 19);
  const index = raced.findIndex((r) => r.status === 201),
    winner = attempts[index]!,
    reservation = raced[index]!.data;
  const loser = winner.actor === org ? rival : org;
  assert.deepEqual(
    (await reserve(near, winner.actor, winner.key)).data,
    reservation,
  );
  assert.equal(
    (await reserve(near, winner.actor, winner.key, { quantity: '1' })).status,
    409,
  );
  const accept = '/requests/' + reservation.requestId + '/accept',
    cancel = '/deliveries/' + reservation.deliveryId + '/cancel';
  const approvals = await Promise.all(
    [1, 2].map(() => api<Result>(accept, winner.actor, 'POST', {})),
  );
  assert.ok(
    approvals.every(
      (r) => r.status === 200 && r.data.deliveryId === reservation.deliveryId,
    ),
  );
  for (const a of [donor, loser, admin])
    assert.equal((await api(accept, a, 'POST', {})).status, 403);
  assert.equal(
    (
      await api(
        '/requests/' + reservation.requestId + '/reject',
        donor,
        'POST',
        {},
      )
    ).status,
    404,
  );
  assert.equal(
    (await api('/requests/' + reservation.requestId, loser)).status,
    403,
  );
  assert.equal(
    (await api('/donations/' + near + '/requests', other)).status,
    403,
  );
  assert.equal(
    (await api<unknown[]>('/donations/' + near + '/requests', donor)).data
      .length,
    1,
  );
  assert.equal(
    (await api<unknown[]>('/requests?allocated=true', winner.actor)).data
      .length,
    1,
  );
  assert.ok(
    (await api<Row>('/donations/' + near, winner.actor)).data.pickupPoint,
  );
  assert.equal((await api('/donations/' + near, loser)).status, 403);
  assert.equal(
    (await api(cancel, loser, 'POST', { reason: 'Denied' })).status,
    403,
  );
  assert.equal(
    (await api(cancel, winner.actor, 'POST', { reason: 'Withdraw' })).status,
    200,
  );
  assert.equal((await api(accept, winner.actor, 'POST', {})).status, 409);
  assert.equal(
    (await api(cancel, admin, 'POST', { reason: 'Duplicate' })).status,
    409,
  );
  const capacityRace = await Promise.all(
    [near, mid].map((id) => reserve(id, org)),
  );
  assert.equal(capacityRace.filter((r) => r.status === 201).length, 1);
  assert.equal(
    capacityRace.filter((r) => r.code === 'CAPACITY_CONFLICT').length,
    1,
  );
  const win = capacityRace.find((r) => r.status === 201)!.data;
  const balance = await sql.query(
    "SELECT reserved::text FROM capacities WHERE orphanage_id=$1 AND unit='KG'",
    [org.id],
  );
  assert.equal(balance.rows[0]?.reserved, '5.500');
  assert.equal(
    (
      await api('/deliveries/' + win.deliveryId + '/cancel', admin, 'POST', {
        reason: 'Admin release',
      })
    ).status,
    200,
  );
  const repeatKey = randomUUID();
  const [again, replay] = await Promise.all([
    reserve(near, org, repeatKey),
    reserve(near, org, repeatKey),
  ]);
  assert.equal(replay.status, 201);
  assert.deepEqual(replay.data, again.data);
  assert.equal(again.status, 201);
  assert.notEqual(again.data.requestId, reservation.requestId);
  await sql.query(
    "UPDATE donations SET use_by=clock_timestamp()-interval '1 minute' WHERE id=$1",
    [near],
  );
  const { expireBatch } = await import('../src/allocation/expiry.js');
  await expireBatch();
  assert.equal((await api(accept, winner.actor, 'POST', {})).status, 409);
  assert.equal(
    (await sql.query('SELECT status FROM donations WHERE id=$1', [near]))
      .rows[0].status,
    'EXPIRED',
  );
  assert.equal(
    (
      await sql.query(
        "SELECT reserved::text FROM capacities WHERE orphanage_id=$1 AND unit='KG'",
        [org.id],
      )
    ).rows[0].reserved,
    '0.000',
  );
  console.log(
    'Phase 6B PASS: discovery, ownership, rollback, replay, 20 competing requests (1 winner), 2 concurrent accepts (same reservation), 2 lots competing for capacity (1 winner), cancellation and re-reservation.',
  );
}
