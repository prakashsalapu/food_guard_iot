import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Principal } from '../src/auth/middleware.js';
import { sweepCustody } from '../src/deliveries/monitoring.js';

type Actor = { id: string; token: string };
type Row = {
  id: string;
  status: string;
  version: number;
  deliveryId: string;
  requestId: string;
  deviceId: string;
  assignmentId: string;
  endAt: string | null;
};
export async function checkDeliveries(
  base: string,
  db: pg.Client,
  make: (
    role: Principal['role'],
    approval?: Principal['approval'],
    verified?: boolean,
  ) => Promise<Actor>,
  checks: string[],
  healthyOnly = false,
) {
  const donor = await make('DONOR', 'PENDING', true);
  const org = await make('ORPHANAGE', 'PENDING', true);
  const a = await make('VOLUNTEER', 'PENDING', true);
  async function api<T = Row>(
    actor: Actor,
    path: string,
    method = 'GET',
    body?: unknown,
    key?: string,
  ) {
    const r = await fetch(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + actor.token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json =
      r.status === 204
        ? {}
        : ((await r.json()) as { data: T; code?: string; nextCursor?: string });
    return { status: r.status, ...json } as {
      status: number;
      data: T;
      code?: string;
      nextCursor?: string;
    };
  }
  async function expect<T = Row>(
    actor: Actor,
    path: string,
    status: number,
    method = 'GET',
    body?: unknown,
    key?: string,
  ) {
    const r = await api<T>(actor, path, method, body, key);
    assert.equal(
      r.status,
      status,
      method +
        ' ' +
        path +
        ' expected ' +
        status +
        ' got ' +
        r.status +
        ' ' +
        (r.code ?? ''),
    );
    return r;
  }
  const mark = (name: string) => {
    checks.push(name);
    console.log('PASS ' + name);
  };
  await db.query(
    "INSERT INTO capacities(orphanage_id,unit,maximum) VALUES ($1,'SERVING',100)",
    [org.id],
  );
  await db.query(
    "INSERT INTO risk_rules(category,version,parameters,demo,effective_at) VALUES ('COOKED','DEMO-1','{}',true,now())",
  );
  async function reserved() {
    const lot = await expect(donor, '/donations', 201, 'POST', {
      category: 'COOKED',
      description: 'Synthetic test lot',
      quantity: '3',
      unit: 'SERVING',
      preparedAt: new Date(Date.now() - 3600000).toISOString(),
      useBy: new Date(Date.now() + 20 * 3600000).toISOString(),
allergens: ['UNKNOWN'], storageHistory: 'Fixture',       pickupPoint: { lat: 12, lng: 77 },
      pickupAddress: 'Synthetic pickup',
    });
    const r = await expect(
      org,
      '/donations/' + lot.data.id + '/requests',
      201,
      'POST',
      {},
      randomUUID(),
    );
    return {
      id: r.data.deliveryId,
      path: '/deliveries/' + r.data.deliveryId,
      lot: lot.data.id,
    };
  }
  if (healthyOnly) {
    // Provision a registry fixture before custody. No administrator account is created.
    const device = 'ISOLATED-AUTONOMOUS';
    await db.query("INSERT INTO iot_devices(code,mode,credential_ref,adc_max) VALUES ($1,'SIMULATED','fixture/device',4095)", [device]);
    await expect(a, '/volunteers/me/availability', 200, 'PATCH', { available: true });
    const job = await reserved();
    await expect(a, job.path + '/claim', 200, 'POST', {}, randomUUID());
    await expect(a, job.path + '/heading', 200, 'POST', {}, randomUUID());
    await expect(a, job.path + '/device-assignment', 201, 'POST', { code: device });
    await expect(a, job.path + '/pickup', 200, 'POST', {
      checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true,
    }, randomUUID());
    await reading(job);
    assert.equal((await expect(a, job.path + '/transit', 200, 'POST', {}, randomUUID())).data.status, 'IN_TRANSIT');
    // Recipient displays the existing delivery-scoped challenge; only its assigned volunteer may submit it.
    await expect(a, job.path + '/receipt-code', 403, 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic inspection' });
    const challenge = await api<{ deliveryCode: string }>(org, job.path + '/receipt-code', 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic inspection' });
    assert.equal(challenge.status, 202); const code = challenge.data.deliveryCode; assert.match(code, /^\d{6}$/);
    const handover = { otp: code };
    await expect(donor, job.path + '/volunteer-receipt', 403, 'POST', handover, randomUUID());
    await expect(a, job.path + '/volunteer-receipt', 400, 'POST', { ...handover, otp: code === '000000' ? '111111' : '000000' }, randomUUID());
    await reading(job);
    assert.equal((await expect(a, job.path + '/volunteer-receipt', 200, 'POST', handover, randomUUID())).data.status, 'DELIVERED');
    await expect(a, job.path + '/volunteer-receipt', 409, 'POST', handover, randomUUID());
    const result = await db.query("SELECT d.status, c.reserved::int, (SELECT count(*)::int FROM users WHERE role='ADMIN') AS admins FROM donations d JOIN capacities c ON c.orphanage_id=$2 WHERE d.id=$1", [job.lot, org.id]);
    assert.deepEqual(result.rows, [{ status: 'DISTRIBUTED', reserved: 0, admins: 0 }]);
    mark('Paired delivery and verified receipt with evaluated telemetry');
    const manual = await reserved();
    await expect(a, manual.path + '/claim', 200, 'POST', {}, randomUUID());
    await expect(a, manual.path + '/heading', 200, 'POST', {}, randomUUID());
    await expect(a, manual.path + '/pickup', 200, 'POST', { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true }, randomUUID());
    await expect(a, manual.path + '/hold', 200, 'POST', { reason: 'MONITORING_UNAVAILABLE' });
    await expect(a, manual.path + '/manual-resume', 409, 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic inspection' }, randomUUID());
    await db.query("UPDATE deliveries SET status='HOLD' WHERE id=$1", [manual.id]);
    await db.query("INSERT INTO audit_logs(entity_type,entity_id,from_state,to_state,reason,request_id) VALUES('DELIVERY',$1,'PICKED_UP','HOLD','MONITORING_UNAVAILABLE',$2)", [manual.id, randomUUID()]);
    await expect(a, manual.path + '/manual-resume', 200, 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic food and packaging inspection' }, randomUUID());
    await sweepCustody();
    assert.equal((await expect(a, manual.path, 200)).data.status, 'PICKED_UP');
    await expect(a, manual.path + '/transit', 200, 'POST', {}, randomUUID());
    await sweepCustody();
    assert.equal((await expect(a, manual.path, 200)).data.status, 'IN_TRANSIT');
    const manualChallenge = await api<{ deliveryCode: string }>(org, manual.path + '/receipt-code', 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic recipient inspection' });
    assert.equal(manualChallenge.status, 202); assert.match(manualChallenge.data.deliveryCode, /^\d{6}$/);
    await expect(a, manual.path + '/volunteer-receipt', 200, 'POST', { otp: manualChallenge.data.deliveryCode }, randomUUID());
    assert.equal((await db.query('SELECT status FROM deliveries WHERE id=$1', [manual.id])).rows[0].status, 'DELIVERED');
    const recipients = await db.query("SELECT owner_id FROM notifications WHERE resource_id=$1 AND kind='DELIVERY_RECEIPT_CONFIRMED'", [manual.id]);
    assert.deepEqual(new Set(recipients.rows.map(row => row.owner_id)), new Set([donor.id, org.id]));
    mark('Manual recovery, worker sweeps, transit and verified receipt without IoT');
    const unsafe = await reserved();
    await expect(a, unsafe.path + '/claim', 200, 'POST', {}, randomUUID());
    await expect(a, unsafe.path + '/heading', 200, 'POST', {}, randomUUID());
    await expect(a, unsafe.path + '/pickup', 200, 'POST', { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true }, randomUUID());
    await db.query("INSERT INTO alerts(delivery_id,rule_id,cause,severity) SELECT id,rule_id,'SPOILAGE','CRITICAL' FROM deliveries WHERE id=$1", [unsafe.id]);
    await sweepCustody();
    assert.equal((await expect(a, unsafe.path, 200)).data.status, 'HOLD');
    await expect(a, unsafe.path + '/manual-resume', 409, 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic inspection' }, randomUUID());
    mark('Genuine critical safety alert remains on hold during worker sweep');
    return;
  }
  const admin = await make('ADMIN'), b = await make('VOLUNTEER'), c = await make('VOLUNTEER');
  const outsider = await make('ORPHANAGE'), pending = await make('VOLUNTEER', 'PENDING', false);
  const unverified = await make('VOLUNTEER', 'APPROVED', false);
  const first = await reserved(),
    second = await reserved();
  const avail = '/volunteers/me/availability',
    near = '/deliveries?view=nearby';
  await expect(pending, avail, 403, 'PATCH', { available: true });
  await expect(unverified, near, 403);
  await expect(a, avail, 400, 'PATCH', {
    available: true,
    servicePoint: { lat: 91, lng: 20 },
  });
  for (const actor of [a, b, c])
    await expect(actor, avail, 200, 'PATCH', {
      available: true,
      servicePoint: { lat: 12, lng: 77 },
    });
  await expect(c, avail, 200, 'PATCH', { available: false });
  assert.equal((await expect<Row[]>(c, near, 200)).data.length, 0);
  await expect(c, first.path + '/claim', 409, 'POST', {}, randomUUID());
  await expect(c, avail, 200, 'PATCH', {
    available: true,
    servicePoint: { lat: 13, lng: 77 },
  });
  assert.equal((await expect<Row[]>(c, near, 200)).data.length, 0);
  await expect(c, first.path + '/claim', 409, 'POST', {}, randomUUID());
  await expect(c, avail, 200, 'PATCH', {
    available: true,
    servicePoint: { lat: 12, lng: 77 },
  });
  const pg1 = await expect<Row[]>(a, near + '&limit=1&radiusM=500', 200);
  assert.ok(pg1.nextCursor);
  assert.equal(pg1.data.length, 1);
  const pg2 = await expect<Row[]>(
    a,
    near + '&limit=1&cursor=' + pg1.nextCursor,
    200,
  );
  assert.notEqual(pg1.data[0]?.id, pg2.data[0]?.id);
  assert.doesNotMatch(
    JSON.stringify(pg1.data),
    /address|contact|pickupLat|pickupPoint/i,
  );
  for (const q of ['radiusM=9999999', 'limit=101', 'cursor=broken'])
    await expect(a, near + '&' + q, 400);
  mark(
    'Volunteer eligibility, coordinates, availability, distance, redaction and cursor pagination',
  );
  await expect(donor, first.path + '/claim', 403, 'POST', {}, randomUUID());
  await expect(a, first.path + '/claim', 400, 'POST', {});
  const key = randomUUID();
  const race = await Promise.all(
    [a, b].map((v) => api(v, first.path + '/claim', 'POST', {}, key)),
  );
  assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
  const winner = race[0]!.status === 200 ? a : b,
    other = winner === a ? b : a;
  assert.deepEqual(
    (await expect(winner, first.path + '/claim', 200, 'POST', {}, key)).data,
    race.find((x) => x.status === 200)!.data,
  );
  await expect(winner, second.path + '/claim', 409, 'POST', {}, randomUUID());
  const third = await reserved();
  const twoJobs = await Promise.all(
    [second, third].map((j) =>
      api(other, j.path + '/claim', 'POST', {}, randomUUID()),
    ),
  );
  assert.deepEqual(twoJobs.map((r) => r.status).sort(), [200, 409]);
  const assigned = twoJobs[0]!.status === 200 ? second : third,
    waiting = assigned === second ? third : second;
  await expect(org, waiting.path + '/cancel', 200, 'POST', {
    reason: 'Reservation cancelled',
  });
  await expect(c, waiting.path + '/claim', 409, 'POST', {}, randomUUID());
  const expired = await reserved();
  await db.query(
    "UPDATE donations SET use_by=now()-interval '1 second' WHERE id=$1",
    [expired.lot],
  );
  await expect(c, expired.path + '/claim', 409, 'POST', {}, randomUUID());
  mark(
    'Atomic claims on Phase 6 reservations, same-key replay, competing deliveries, cancelled and expired denial',
  );
  const device = {
    code: 'SIM-PHASE7A',
    credentialRef: 'secret/foodguard/device',
    adcMax: 4095,
    mode: 'SIMULATED',
  };
  await expect(winner, '/admin/devices', 403, 'POST', device);
  await expect(admin, '/admin/devices', 409, 'POST', {
    ...device,
    mode: 'PHYSICAL',
  });
  const reg = await expect(admin, '/admin/devices', 201, 'POST', device);
  assert.doesNotMatch(JSON.stringify(reg.data), /credential|secret/);
  await expect(admin, '/admin/devices', 409, 'POST', device);
  assert.equal(
    (await expect<Row[]>(admin, '/admin/devices', 200)).data.length,
    1,
  );
  const devicePath = '/admin/devices/' + reg.data.id;
  const payload = { code: device.code };
  const paired = await Promise.all([
    api(winner, first.path + '/device-assignment', 'POST', payload),
    api(other, assigned.path + '/device-assignment', 'POST', payload),
  ]);
  assert.deepEqual(paired.map((r) => r.status).sort(), [201, 409]);
  const pairedVol = paired[0]!.status === 201 ? winner : other,
    pairedJob = pairedVol === winner ? first : assigned;
  await expect(
    pairedVol,
    pairedJob.path + '/device-assignment',
    409,
    'POST',
    payload,
  );
  await expect(pairedVol, pairedJob.path + '/device-assignment', 204, 'DELETE');
  await expect(
    other,
    assigned.path + '/device-assignment',
    201,
    'POST',
    payload,
  );
  await expect(other, assigned.path + '/release', 200, 'POST', {
    reason: 'Shift ended',
  });
  await expect(other, assigned.path + '/location', 403);
  assert.ok(
    (await expect<Row[]>(admin, devicePath + '/assignments', 200)).data.every(
      (r) => r.endAt,
    ),
  );
  const historyAttempt = await db.query(
    'SELECT id FROM device_assignments WHERE end_at IS NOT NULL LIMIT 1',
  );
  await assert.rejects(
    db.query('UPDATE device_assignments SET end_at=now() WHERE id=$1', [
      historyAttempt.rows[0].id,
    ]),
    (e: { code?: string }) => e.code === '23514',
  );
  mark(
    'Admin registry, environment mode, concurrent pairing, immutable closed intervals, explicit and volunteer release',
  );
  const pick = {
    checklist: { identityChecked: true, packagingInspected: true },
    packagingCondition: 'INTACT',
  };
  await expect(winner, first.path + '/heading', 200, 'POST', {}, randomUUID());
  await expect(winner, first.path + '/pickup', 409, 'POST', pick, randomUUID());
  await expect(winner, first.path + '/device-assignment', 201, 'POST', payload);
  await expect(
    winner,
    first.path + '/pickup',
    400,
    'POST',
    { ...pick, checklist: {} },
    randomUUID(),
  );
  const pickupKey = randomUUID();
  await expect(winner, first.path + '/pickup', 200, 'POST', pick, pickupKey);
  await expect(winner, first.path + '/pickup', 200, 'POST', pick, pickupKey);
  await reading(first);
  await expect(winner, first.path + '/transit', 200, 'POST', {}, randomUUID());
  await expect(org, first.path + '/cancel', 409, 'POST', {
    reason: 'Too late',
  });
  const capture = await db.query<{ at: Date }>(
    'SELECT clock_timestamp() AS at',
  );
  const point = {
    lat: 12,
    lng: 77,
    accuracyM: 5,
    consent: true,
    capturedAt: capture.rows[0]!.at.toISOString(),
  };
  await expect(c, first.path + '/location', 403, 'POST', point);
  await expect(winner, first.path + '/location', 400, 'POST', {
    ...point,
    consent: false,
  });
  for (const t of ['2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z'])
    await expect(winner, first.path + '/location', 409, 'POST', {
      ...point,
      capturedAt: t,
    });
  await expect(winner, first.path + '/location', 201, 'POST', point);
  for (const participant of [org, admin, donor])
    await expect(participant, first.path + '/location', 200);
  await expect(outsider, first.path + '/location/history', 403);
  assert.equal(
    (await expect<Row[]>(org, first.path + '/location/history', 200)).data
      .length,
    1,
  );
  mark(
    'Paired and inspected pickup, consent, authorized location/history and capture-time bounds',
  );
  const outcome = {
    otp: '000000',
    inspection: 'Fixture recipient inspection',
    quantity: '3',
    unit: 'SERVING',
  };
  // The hypothetical recipient has no challenge yet. A stale stream must block receipt before OTP validation.
  const noCode = await api(org, first.path + '/receipt', 'POST', outcome, randomUUID());
  assert.ok(noCode.code === 'STATE_CONFLICT' || noCode.code === 'INVALID_OTP');
  async function reading(job: { id: string }) {
    await db.query(
      `INSERT INTO sensor_readings(assignment_id,device_id,boot_id,sequence,captured_at,temperature_c,humidity_pct,
      gas_resistance_ohm,pressure_hpa,mq2_raw,buzzer,quality,evaluated_rule_id) SELECT a.id,a.device_id,gen_random_uuid(),1,clock_timestamp(),20,40,1000,1000,2,false,'COMPLETE',j.rule_id
      FROM device_assignments a JOIN deliveries j ON j.id=a.delivery_id WHERE a.delivery_id=$1 AND a.end_at IS NULL`,
      [job.id],
    );
  }
  await expect(admin, devicePath, 200, 'PATCH', {
    enabled: false,
    reason: 'Registry review',
  });
  assert.equal((await expect(admin, first.path, 200)).data.status, 'HOLD');
  const review = {
    inspection: 'Fixture inspection completed',
    disposition: 'Documented review',
  };
  await expect(org, first.path + '/resume', 403, 'POST', review);
  await expect(admin, first.path + '/resume', 409, 'POST', review);
  await expect(admin, devicePath, 200, 'PATCH', {
    enabled: true,
    reason: 'Registry review completed',
  });
  await reading(first);
  await expect(outsider, first.path + '/alerts', 403);
  const alerts = (await expect<Row[]>(admin, first.path + '/alerts', 200)).data;
  assert.ok(alerts.length);
  for (const alert of alerts)
    await expect(
      admin,
      '/alerts/' + alert.id + '/resolve',
      200,
      'POST',
      review,
    );
  assert.equal((await expect(admin, first.path, 200)).data.status, 'HOLD');
  await expect(admin, first.path + '/resume', 200, 'POST', review);
  mark(
    'Device disabling raises hold, blocking causes require separate review and explicit admin resume',
  );
  let otp = '';
  await reading(first);
  await expect(outsider, first.path + '/receipt-code', 403, 'POST', {});
  otp = (await api<{ deliveryCode: string }>(org, first.path + '/receipt-code', 'POST', { manualSafetyConfirmed: true, inspection: 'Synthetic inspection' })).data.deliveryCode;
  assert.match(otp, /^\d{6}$/);
  await expect(org, first.path + '/receipt-code', 429, 'POST', {});
  const wrong = { ...outcome, otp: otp === '000000' ? '000001' : '000000' };
  await expect(org, first.path + '/receipt', 400, 'POST', wrong, randomUUID());
  assert.equal(
    (
      await db.query(
        'SELECT attempts FROM receipt_challenges WHERE delivery_id=$1',
        [first.id],
      )
    ).rows[0].attempts,
    1,
  );
  await expect(
    org,
    first.path + '/receipt',
    409,
    'POST',
    { ...outcome, otp, quantity: '2' },
    randomUUID(),
  );
  const before = (
    await db.query('SELECT reserved FROM capacities WHERE orphanage_id=$1', [
      org.id,
    ])
  ).rows[0].reserved;
  await db.query('UPDATE capacities SET reserved=0 WHERE orphanage_id=$1', [
    org.id,
  ]);
  await reading(first);
  await expect(
    org,
    first.path + '/receipt',
    409,
    'POST',
    { ...outcome, otp },
    randomUUID(),
  );
  const rollback = await db.query(
    `SELECT used_at IS NULL AS unused,(SELECT count(*)::int FROM waste_records WHERE delivery_id=$1) AS outcomes,
    (SELECT count(*)::int FROM device_assignments WHERE delivery_id=$1 AND end_at IS NULL) AS paired FROM receipt_challenges WHERE delivery_id=$1`,
    [first.id],
  );
  assert.deepEqual(rollback.rows[0], { unused: true, outcomes: 0, paired: 1 });
  await db.query('UPDATE capacities SET reserved=$2 WHERE orphanage_id=$1', [
    org.id,
    before,
  ]);
  await reading(first);
  const receiptKey = randomUUID(),
    accepted = { ...outcome, otp };
  const complete = await expect(
    org,
    first.path + '/receipt',
    200,
    'POST',
    accepted,
    receiptKey,
  );
  assert.equal(complete.data.status, 'DELIVERED');
  assert.deepEqual(
    (
      await expect(
        org,
        first.path + '/receipt',
        200,
        'POST',
        accepted,
        receiptKey,
      )
    ).data,
    complete.data,
  );
  await expect(
    org,
    first.path + '/receipt',
    409,
    'POST',
    { ...accepted, quantity: '2' },
    receiptKey,
  );
  await expect(winner, first.path + '/location', 409, 'POST', point);
  assert.equal(
    (await expect<Row[]>(winner, '/deliveries?view=history', 200)).data[0]!.id,
    first.id,
  );
  assert.equal(
    (await expect<Row[]>(winner, '/deliveries?view=active', 200)).data.length,
    0,
  );
  mark(
    'Receipt code ownership, resend limit, failed attempts, rollback, full-lot receipt, idempotency and terminal privacy',
  );
  await expect(c, assigned.path + '/claim', 200, 'POST', {}, randomUUID());
  await expect(c, assigned.path + '/device-assignment', 201, 'POST', payload);
  await expect(c, assigned.path + '/heading', 200, 'POST', {}, randomUUID());
  await expect(c, assigned.path + '/pickup', 200, 'POST', pick, randomUUID());
  // Advance the no-data deadline in this disposable fixture without sleeping.
  await db.query(
    "UPDATE deliveries SET pickup_at=clock_timestamp()-interval '60 seconds' WHERE id=$1",
    [assigned.id],
  );
  await sweepCustody();
  assert.equal((await expect(admin, assigned.path, 200)).data.status, 'HOLD');
  const [stale] = (await expect<Row[]>(admin, assigned.path + '/alerts', 200))
    .data;
  assert.ok(stale);
  await expect(admin, '/alerts/' + stale.id + '/resolve', 409, 'POST', review);
  await reading(assigned);
  await expect(admin, '/alerts/' + stale.id + '/resolve', 200, 'POST', review);
  await expect(admin, assigned.path + '/resume', 200, 'POST', review);
  await expect(c, assigned.path + '/hold', 200, 'POST', {
    reason: 'Inspection required',
  });
  // A complete sample without evaluation evidence must never authorize handover.
  await db.query(
    'UPDATE sensor_readings SET evaluated_rule_id=NULL WHERE assignment_id IN (SELECT id FROM device_assignments WHERE delivery_id=$1)',
    [assigned.id],
  );
  await expect(admin, assigned.path + '/resume', 409, 'POST', review);
  const unreviewed = (
    await expect<(Row & { cause: string })[]>(
      admin,
      assigned.path + '/alerts',
      200,
    )
  ).data.find((alert) => alert.cause === 'MONITORING_UNREVIEWED');
  assert.ok(unreviewed);
  await reading(assigned);
  await expect(
    admin,
    '/alerts/' + unreviewed.id + '/resolve',
    200,
    'POST',
    review,
  );
  await expect(admin, assigned.path + '/resume', 200, 'POST', review);
  await db.query(
    "UPDATE donations SET use_by=clock_timestamp()-interval '1 second' WHERE id=$1",
    [assigned.lot],
  );
  await sweepCustody();
  await expect(admin, assigned.path + '/resume', 409, 'POST', review);
  mark(
    'Stale grace deadline, unevaluated sample and use-by expiry block custody resumption',
  );
  const reject = {
    inspection: 'Reviewed in isolated fixture',
    reason: 'Recipient declined',
    disposalOutcome: 'Recorded disposal',
    unit: 'SERVING',
    quantity: '3',
  };
  await expect(c, assigned.path + '/reject', 403, 'POST', reject, randomUUID());
  await expect(
    admin,
    assigned.path + '/reject',
    200,
    'POST',
    reject,
    randomUUID(),
  );
  const results =
    await db.query(`SELECT d.status,w.accepted_quantity::int AS accepted,w.rejected_quantity::int AS rejected
    FROM waste_records w JOIN deliveries j ON j.id=w.delivery_id JOIN donations d ON d.id=j.donation_id ORDER BY accepted DESC`);
  assert.deepEqual(results.rows, [
    { status: 'DISTRIBUTED', accepted: 3, rejected: 0 },
    { status: 'REJECTED', accepted: 0, rejected: 3 },
  ]);
  assert.equal(
    (
      await db.query(
        'SELECT count(*)::int AS n FROM device_assignments WHERE end_at IS NULL',
      )
    ).rows[0].n,
    0,
  );
  mark(
    'Rejection from hold, reconciled terminal quantities and automatic device release',
  );
}
