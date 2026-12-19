import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { env } from '../src/config/env.js';
import { pickup, receipt, demoReceipt } from '../src/deliveries/schemas.js';
import { enforceHold, monitoring } from '../src/deliveries/monitoring.js';
import type { Tx } from '../src/donations/repository.js';
import type { Job } from '../src/deliveries/repository.js';

test('hardware bypass requires supervised development/test and is rejected in production', () => {
  for (const [nodeEnv, required, supervised, status] of [
    ['development', 'false', 'false', 23], ['production', 'false', 'true', 23],
    ['test', 'false', 'true', 0], ['production', 'true', 'false', 0],
  ] as const) {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      "import('./src/config/env.ts').then(() => process.exit(0)).catch(() => process.exit(23))"], {
      env: { ...process.env, NODE_ENV: nodeEnv, IOT_REQUIRED: required, SUPERVISED_DEMO: supervised, FRONTEND_ORIGIN: 'https://example.invalid', JWT_SECRET: 'isolated-config-test-secret-32-characters' },
      stdio: 'ignore',
    });
    assert.equal(result.status, status, `${nodeEnv}/${required}/${supervised}`);
  }
});

test('manual safety is mandatory at both pickup and receipt; IoT mode restores original contracts', () => {
  const previous = env.IOT_REQUIRED;
  const collection = { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT' };
  const handover = { quantity: '1', unit: 'KG', inspection: 'Inspected food and packaging', otp: '123456' };
  try {
    env.IOT_REQUIRED = false;
    for (const [schema, body] of [[pickup, collection], [receipt, handover]] as const) {
      assert.equal(schema.safeParse(body).success, false);
      assert.equal(schema.safeParse({ ...body, manualSafetyConfirmed: false }).success, false);
      assert.equal(schema.safeParse({ ...body, manualSafetyConfirmed: true }).success, true);
    }
    assert.equal(receipt.safeParse({ ...handover, manualSafetyConfirmed: true, otp: '' }).success, false);
    env.IOT_REQUIRED = true;
    assert.equal(pickup.safeParse(collection).success, true);
    assert.equal(receipt.safeParse(handover).success, true);
  } finally { env.IOT_REQUIRED = previous; }
});

test('manual monitoring SQL bypasses only hardware gates and retains expiry and critical holds', async () => {
  const previous = env.IOT_REQUIRED;
  let cause: string | null = null;
  let critical = false;
  let updates = 0;
  const tx = {
    $queryRaw: async (query: { text: string; values: unknown[] }) => {
      assert.ok(query.text.indexOf("THEN 'EXPIRED'") < query.text.indexOf('THEN NULL'));
      assert.ok(query.values.includes(false));
      return [{ cause, critical, quality: null, capturedAt: null, warning: false }];
    },
    delivery: { update: async () => { updates++; }, findUniqueOrThrow: async () => ({ version: 2 }) },
    auditLog: { create: async () => ({ id: 'event' }) },
    notification: { createMany: async () => ({}) }, outbox: { create: async () => ({}) },
  } as unknown as Tx;
  const job = () => ({ id: 'delivery', status: 'IN_TRANSIT', version: 1, rule_id: null, donation: { donor_id: 'donor' }, orphanage_id: 'recipient', volunteer_id: 'volunteer' }) as Job;
  try {
    env.IOT_REQUIRED = false;
    assert.equal((await enforceHold(tx, job(), 'trace')).quality, null);
    assert.equal(updates, 0);
    cause = 'EXPIRED'; await enforceHold(tx, job(), 'trace'); assert.equal(updates, 1);
    cause = null; critical = true; const held = job(); await enforceHold(tx, held, 'trace'); assert.equal(updates, 2);
    await enforceHold(tx, held, 'trace-retry');
    assert.equal(updates, 2, 'Repeated evaluations must not write duplicate hold transitions');
  } finally { env.IOT_REQUIRED = previous; }
});

test('telemetry alert filtering is conditional and does not exempt spoilage or expiry', async () => {
  const previous = env.IOT_REQUIRED;
  const queries: Array<{ text: string; values: unknown[] }> = [];
  const tx = { $queryRaw: async (query: { text: string; values: unknown[] }) => {
    queries.push(query);
    return [{ cause: null, critical: false, warning: false, quality: null, capturedAt: null }];
  } } as unknown as Tx;
  try {
    env.IOT_REQUIRED = false; await monitoring(tx, 'delivery');
    env.IOT_REQUIRED = true; await monitoring(tx, 'delivery');
    for (const query of queries) {
      for (const cause of ['MONITORING_UNAVAILABLE', 'MONITORING_STALE']) assert.ok(query.text.includes(cause));
      assert.ok(query.text.includes("THEN 'EXPIRED'"));
      assert.ok(!query.text.includes("'SPOILAGE'"));
      assert.ok(!query.text.includes("'MONITORING_DEGRADED','MONITORING_UNREVIEWED'"));
    }
    assert.ok(queries[0]!.values.includes(false));
    assert.ok(queries[1]!.values.includes(true));
  } finally { env.IOT_REQUIRED = previous; }
});

test('complete manual custody flow retains GPS, status events and recipient OTP verification', async () => {
  const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
  const { Prisma } = await import('../src/generated/prisma/client.js');
  const { run } = await import('../src/deliveries/lifecycle.js');
  const { issueCode } = await import('../src/deliveries/receipts.js');
  const { postLocation } = await import('../src/deliveries/service.js');
  const previous = env.IOT_REQUIRED, previousDemo = env.SUPERVISED_DEMO; env.IOT_REQUIRED = false; env.SUPERVISED_DEMO = true;
  const db = getPrisma(), original = db.$transaction;
  let actor = { id: 'volunteer', sessionId: 'session', role: 'VOLUNTEER' as 'VOLUNTEER' | 'ORPHANAGE', approval: 'APPROVED' as const, verified: true };
  const at = new Date();
  const job = { id: 'delivery', status: 'AWAITING_CLAIM', version: 1, volunteer_id: null as string | null, orphanage_id: 'recipient', donation_id: 'food', request_id: 'request', pickup_at: null, rule_id: null,
    donation: { donor_id: 'donor', status: 'RESERVED', category: 'COOKED', quantity: new Prisma.Decimal(1), unit: 'KG', use_by: new Date(+at + 3600000) }, request: { status: 'ACCEPTED' } };
  let challenge: Record<string, unknown> | null = null;
  const states: string[] = [], sockets: unknown[] = [];
  const tx = {
    $queryRaw: async (query: TemplateStringsArray | { strings: readonly string[] }) => {
      const sql = Array.from('strings' in query ? query.strings : query).join('?');
      if (sql.includes('SELECT u.role, u.approval')) return [{ role: actor.role, approval: actor.approval, verified_at: at, user_id: actor.id, expires_at: new Date(+at + 3600000) }];
      if (sql.includes('clock_timestamp() AS at')) return [{ at }];
      if (sql.includes('AS cause')) return [{ cause: null, critical: false, warning: false, quality: null, capturedAt: null }];
      if (sql.includes('SELECT id FROM users WHERE id IN')) return [{ id: 'donor' }, { id: 'recipient' }];
      if (sql.includes('UPDATE deliveries j SET')) { job.status = 'ASSIGNED'; job.volunteer_id = actor.id; return [{ id: job.id }]; }
      if (sql.includes('SELECT dev.mode')) return [];
      if (sql.includes('INSERT INTO location_history')) return [{ id: 'gps', capturedAt: at }];
      return [{ id: 'food' }];
    },
    $executeRaw: async () => 1,
    riskRule: { upsert: async () => ({ id: 'manual-policy' }) },
    delivery: { findFirst: async () => null, findUniqueOrThrow: async () => ({ ...job, donation: { ...job.donation } }), update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(job, { ...data, version: job.version + 1 }); return job; } },
    auditLog: { create: async ({ data }: { data: { to_state: string } }) => { states.push(data.to_state); return { id: String(states.length) }; } },
    notification: { createMany: async () => ({}) }, outbox: { create: async (value: unknown) => { sockets.push(value); } },
    receiptChallenge: { findFirst: async () => challenge, create: async ({ data }: { data: Record<string, unknown> }) => { challenge = { ...data, attempts: 0 }; }, updateMany: async () => ({}), update: async () => ({}) },
    user: { findUniqueOrThrow: async () => ({ email: 'recipient@example.invalid' }) },
    wasteRecord: { create: async () => ({}) },
  } as unknown as Tx;
  db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
  try {
    await run(actor, job.id, { action: 'claim', body: {} }, 'trace'); assert.equal(job.status, 'ASSIGNED');
    const collection = { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true };
    await assert.rejects(run(actor, job.id, { action: 'pickup', body: pickup.parse(collection) }, 'trace'), /heading to pickup/);
    await run(actor, job.id, { action: 'heading', body: {} }, 'trace');
    env.IOT_REQUIRED = true;
    await assert.rejects(run(actor, job.id, { action: 'pickup', body: pickup.parse(collection) }, 'trace'), /paired device/);
    env.IOT_REQUIRED = false;
    await run(actor, job.id, { action: 'pickup', body: pickup.parse(collection) }, 'trace');
    assert.equal(job.status, 'PICKED_UP'); assert.equal(job.rule_id, 'manual-policy');
    job.donation.status = 'IN_DELIVERY';
    await run(actor, job.id, { action: 'transit', body: {} }, 'trace');
    assert.equal(job.status, 'IN_TRANSIT');
    await postLocation(actor, job.id, { consent: true, lat: 12, lng: 77, accuracyM: 5, capturedAt: at.toISOString() }, 'trace');
    job.donation.status = 'IN_DELIVERY';
    actor = { ...actor, id: 'recipient', role: 'ORPHANAGE' };
    env.IOT_REQUIRED = true;
    let emailed = '';
    const emailResult = await issueCode(actor, job.id, 'trace', async (_email, code) => { emailed = code; });
    assert.match(emailed, /^\d{6}$/);
    assert.equal(emailResult.demoCode, undefined);
    challenge = null;
    env.IOT_REQUIRED = false;
    const result = await issueCode(actor, job.id, 'trace', async () => { throw new Error('Demo must not send mail'); }, { manualSafetyConfirmed: true, inspection: 'Recipient inspected food' });
    const otp = result.demoCode!;
    actor = { ...actor, id: 'volunteer', role: 'VOLUNTEER' };
    const body = { quantity: '1', unit: 'KG', inspection: 'Manually inspected food and packaging', manualSafetyConfirmed: true, otp };
    await assert.rejects(run(actor, job.id, { action: 'demo-receipt', body: demoReceipt.parse({ ...body, otp: otp === '0000' ? '1111' : '0000' }) }, 'trace'), /invalid or expired/);
    await run(actor, job.id, { action: 'demo-receipt', body: demoReceipt.parse(body) }, 'trace');
    assert.equal(job.status, 'DELIVERED');
    for (const state of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) assert.ok(states.includes(state));
    assert.ok(sockets.length >= 4);
  } finally { db.$transaction = original; env.IOT_REQUIRED = previous; env.SUPERVISED_DEMO = previousDemo; await disconnectDatabase(); }
});

test('four-digit OTP expires, locks after five failures, and is single use; email mode stays six digits', async () => {
  const { createHmac } = await import('node:crypto');
  const { verifyCode } = await import('../src/deliveries/receipts.js');
  const at = new Date();
  const code = '0042';
  const make = () => ({ id: 'challenge', attempts: 0, expires_at: new Date(+at + 600000), used_at: null as Date | null, invalidated_at: null as Date | null,
    code_digest: createHmac('sha256', env.JWT_SECRET!).update('foodguard/receipt/challenge/' + code).digest('hex') });
  let challenge = make();
  const tx = {
    $queryRaw: async () => [{ at }],
    receiptChallenge: {
      findFirst: async () => challenge.expires_at > at && !challenge.used_at && !challenge.invalidated_at && challenge.attempts < 5 ? challenge : null,
      update: async ({ data }: { data: { attempts?: { increment: number }; used_at?: Date; invalidated_at?: Date } }) => { if (data.attempts) challenge.attempts += data.attempts.increment; if (data.used_at) challenge.used_at = data.used_at; if (data.invalidated_at) challenge.invalidated_at = data.invalidated_at; },
    },
  } as unknown as Tx;
  const job = { id: 'delivery', orphanage_id: 'recipient' } as Job;
  for (let attempt = 0; attempt < 5; attempt++) assert.equal(await verifyCode(tx, job, '9999'), false);
  assert.equal(await verifyCode(tx, job, code), false);
  challenge = make(); challenge.expires_at = new Date(+at - 1);
  assert.equal(await verifyCode(tx, job, code), false);
  challenge = make(); assert.equal(await verifyCode(tx, job, code), true);
  assert.equal(await verifyCode(tx, job, code), false);
  assert.equal(demoReceipt.safeParse({ quantity: '1', unit: 'KG', inspection: 'Inspected', manualSafetyConfirmed: true, otp: '123456' }).success, false);
});
