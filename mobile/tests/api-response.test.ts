import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readApiResponse } from '../src/lib/api-response.ts';

test('successful empty responses and JSON responses are handled correctly', async () => {
  assert.equal(await readApiResponse(new Response(null, { status: 204 })), undefined);
  assert.deepEqual(await readApiResponse(new Response('{"data":{"id":"test"}}', { status: 200 })), { data: { id: 'test' } });
});
