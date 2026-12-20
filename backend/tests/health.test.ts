import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { databaseReady, disconnectDatabase, getPrisma } from '../src/database/client.js';

test('Phase 2 health and error contracts survive database integration', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    for (const path of ['/api/health', '/health/live']) {
      const response = await fetch(origin + path, { headers: { Origin: env.FRONTEND_ORIGIN } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
      assert.deepEqual(await response.json(), { data: { status: 'ok' } });
      assert.equal(response.headers.get('access-control-allow-origin'), env.FRONTEND_ORIGIN);
    }
    const missing = await fetch(origin + '/missing');
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).code, 'NOT_FOUND');
    if (!env.FOOD_REQUIREMENTS_ENABLED) {
      const disabled = await fetch(origin + '/api/v1/food-requirements');
      assert.equal(disabled.status, 404);
    }
    const malformed = await fetch(origin + '/missing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).code, 'VALIDATION_ERROR');
    if (!env.DATABASE_URL || process.env.FG_UNIT_TEST === '1') {
      const ready = await fetch(origin + '/health/ready');
      assert.equal(ready.status, 503);
      assert.deepEqual(await ready.json(), { data: { status: 'unavailable' } });
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await disconnectDatabase();
  }
});

test('concurrent readiness probes share the same database check and report failures', async () => {
  const db = getPrisma();
  const original = db.$queryRaw;
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  db.$queryRaw = (async () => { calls++; await gate; return [{ '?column?': 1 }]; }) as unknown as typeof original;
  try {
    const first = databaseReady(), second = databaseReady();
    await Promise.resolve();
    assert.equal(calls, 1);
    release();
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    db.$queryRaw = (async () => { throw new Error('unavailable'); }) as unknown as typeof original;
    assert.equal(await databaseReady(), false);
  } finally { db.$queryRaw = original; await disconnectDatabase(); }
});

test('stalled concurrent readiness probes return unavailable without multiplying database checks', { timeout: 10000 }, async () => {
  const db = getPrisma(); const original = db.$queryRaw;
  let release!: () => void, calls = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  db.$queryRaw = (async () => { calls++; await gate; return []; }) as unknown as typeof original;
  try {
    const started = Date.now();
    assert.deepEqual(await Promise.all([databaseReady(), databaseReady()]), [false, false]);
    assert.equal(calls, 1);
    assert.ok(Date.now() - started >= 3500);
  } finally {
    release();
    await new Promise(resolve => setImmediate(resolve));
    db.$queryRaw = original; await disconnectDatabase();
  }
});
