import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { disconnectDatabase } from '../src/database/client.js';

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
    const malformed = await fetch(origin + '/missing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).code, 'VALIDATION_ERROR');
    if (!env.DATABASE_URL) {
      const ready = await fetch(origin + '/health/ready');
      assert.equal(ready.status, 503);
      assert.deepEqual(await ready.json(), { data: { status: 'unavailable' } });
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await disconnectDatabase();
  }
});
