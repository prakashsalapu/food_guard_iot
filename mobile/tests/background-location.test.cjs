/* global __dirname */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

function fixture(send, refresh, initiallyStarted = true) {
  const key = 'foodguard.delivery.location.session.v1';
  const session = { owner: 'volunteer', delivery: 'delivery', token: 'old-token', version: 2 };
  const storage = new Map([[key, JSON.stringify(session)]]);
  const appState = { currentState: 'background' };
  let task, starts = 0, started = initiallyStarted;
  const dependencies = {
    'react-native': { AppState: appState },
    'expo-task-manager': { defineTask: (_name, callback) => { task = callback; } },
    'expo-location': { Accuracy: { High: 4 }, hasStartedLocationUpdatesAsync: async () => started, stopLocationUpdatesAsync: async () => { started = false; }, startLocationUpdatesAsync: async () => { starts++; started = true; } },
    'expo-secure-store': { getItemAsync: async name => storage.get(name) ?? null, setItemAsync: async (name, value) => { storage.set(name, value); }, deleteItemAsync: async name => { storage.delete(name); } },
    './api': { apiRoot: () => 'https://isolated.invalid/api' },
    './session-refresh': { refreshNativeSession: refresh ?? (async () => ({ accessToken: 'new-token', user: { id: session.owner, role: 'VOLUNTEER' } })) },
  };
  function load(name) {
    const source = readFileSync(join(__dirname, '../src/lib', name + '.ts'), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', 'fetch', '__DEV__', code)(id => {
      if (id === './tracking-lifecycle' || id === './live-location') return load(id.slice(2));
      if (!(id in dependencies)) throw new Error('Unexpected native dependency: ' + id);
      return dependencies[id];
    }, module, module.exports, send, false);
    return module.exports;
  }
  const api = load('background-location');
  const run = () => task({ data: { locations: [{ timestamp: Date.now() - 100, coords: { latitude: 17, longitude: 78, accuracy: 10 } }] } });
  return { api, appState, storage, key, run, starts: () => starts, started: () => started };
}
const detail = () => new Response(JSON.stringify({ data: { status: 'IN_TRANSIT' } }), { status: 200 });
test('resuming the app while a background detail read is pending never posts a competing GPS fix', async () => {
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const reading = new Promise(resolve => { entered = resolve; });
  let uploads = 0;
  const f = fixture(async (_url, options) => {
    if (options.method === 'POST') { uploads++; return new Response('{}', { status: 201 }); }
    entered(); await gate; return detail();
  });
  const pending = f.run(); await reading;
  f.appState.currentState = 'active'; release(); await pending;
  assert.equal(uploads, 0);
});
test('background refresh keeps the service version so the next start reuses native tracking', async () => {
  let reads = 0;
  const f = fixture(async (_url, options) => options.method === 'POST' ? new Response('{}', { status: 201 }) : (++reads === 1 ? new Response('{}', { status: 401 }) : detail()));
  await f.run();
  const saved = JSON.parse(f.storage.get(f.key));
  assert.equal(saved.version, 2); assert.equal(saved.token, 'new-token');
  f.appState.currentState = 'active';
  await f.api.startBackgroundTracking({ owner: saved.owner, delivery: saved.delivery, token: saved.token });
  assert.equal(f.starts(), 0);
});
test('a queued service start is discarded if the app has already moved to the background', async () => {
  for (const afterReadStarted of [false, true]) {
    const f = fixture(async () => detail(), undefined, false);
    f.appState.currentState = 'active';
    const pending = f.api.startBackgroundTracking({ owner: 'volunteer', delivery: 'delivery', token: 'old-token' });
    if (afterReadStarted) await Promise.resolve();
    f.appState.currentState = 'background';
    await pending;
    assert.equal(f.starts(), 0);
  }
});
test('refresh access denial clears background credentials and stops the native location service', async () => {
  const f = fixture(async () => new Response('{}', { status: 401 }), async () => { throw Object.assign(new Error('denied'), { status: 403 }); });
  await f.run();
  assert.equal(f.storage.has(f.key), false);
  assert.equal(f.started(), false);
});
