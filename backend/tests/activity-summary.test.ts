import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

process.env.JWT_SECRET = 'test-only-signing-key-with-more-than-thirty-two-characters';
const { app } = await import('../src/app.js');

test('activity summary rejects unauthenticated requests', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    for (const endpoint of ['activity-summary', 'activity-history']) {
      const response: Response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/users/00000000-0000-4000-8000-000000000000/${endpoint}`);
      assert.equal(response.status, 401);
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
