import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundedFetch, reconnectDelay, requestFeedback } from '../src/lib/session-lifecycle.ts';

test('reconnection jitter remains within the bounded recovery window', () => {
  assert.equal(reconnectDelay(3000, 0), 2400);
  assert.equal(reconnectDelay(3000, 1), 3000);
  assert.equal(reconnectDelay(60000, 1), 30000);
});

test('a stalled network aborts once without automatically repeating a write', async () => {
  let calls = 0;
  const stalled: typeof fetch = async (_input, options) => {
    calls++;
    return new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  };
  await assert.rejects(boundedFetch('https://example.invalid', { method: 'POST', body: '{}' }, stalled, 5), /aborted/);
  assert.equal(calls, 1);
  const healthy: typeof fetch = async () => new Response('{}', { status: 200 });
  assert.equal((await boundedFetch('https://example.invalid', {}, healthy)).status, 200);
});
test('caller cancellation reaches the in-flight transport', async () => {
  const caller = new AbortController();
  let received: AbortSignal | null | undefined;
  const send: typeof fetch = async (_input, options) => { received = options?.signal; return new Promise((_resolve, reject) => received?.addEventListener('abort', () => reject(new Error('cancelled')))); };
  const pending = boundedFetch('https://example.invalid', { signal: caller.signal }, send);
  caller.abort();
  await assert.rejects(pending, /cancelled/);
  assert.equal(received?.aborted, true);
});
test('request fallback messages do not expose HTTP diagnostics', () => {
  for (const status of [400, 401, 403, 404, 409, 429, 500]) assert.doesNotMatch(requestFeedback(status), /HTTP|localhost|Metro/);
});
