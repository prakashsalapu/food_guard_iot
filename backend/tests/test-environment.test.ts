import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertIsolatedBrowserEnvironment,
  assertIsolatedBrowserServer,
  isolatedBrowserProbe,
} from '../scripts/test-environment.mjs';

test('browser test execution requires explicit opt-in', () => {
  const original = process.env.FG_BROWSER_TEST;
  try {
    delete process.env.FG_BROWSER_TEST;
    assert.throws(assertIsolatedBrowserEnvironment, /FG_BROWSER_TEST=yes/);
    process.env.FG_BROWSER_TEST = 'yes';
    assert.doesNotThrow(assertIsolatedBrowserEnvironment);
  } finally {
    if (original === undefined) delete process.env.FG_BROWSER_TEST;
    else process.env.FG_BROWSER_TEST = original;
  }
});

test('browser tests reject a server without the isolated fixture marker', async (context) => {
  context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  await assert.rejects(assertIsolatedBrowserServer(), /verified isolated browser fixture/);
});

test('browser tests reject an unreachable fixture', async (context) => {
  context.mock.method(globalThis, 'fetch', async () => { throw new Error('Connection refused'); });
  await assert.rejects(assertIsolatedBrowserServer(), /verified isolated browser fixture/);
});

test('browser tests recognize the verified fixture on the browser API origin', async (context) => {
  const { path, header, value } = isolatedBrowserProbe;
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, `http://localhost:5084${path}`);
    assert.equal(options.redirect, 'error');
    return new Response(null, { status: 204, headers: { [header]: value } });
  });
  await assertIsolatedBrowserServer();
});
