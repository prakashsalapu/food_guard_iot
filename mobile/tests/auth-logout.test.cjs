/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const path = require('node:path');

function harness(fetchImpl, FileReaderImpl = class {}) {
  const stored = new Map();
  const writes = [];
  const react = { createContext: () => ({}), useCallback: f => f, useContext: () => null, useEffect: () => {}, useMemo: f => f(), useRef: value => ({ current: value }), useState: value => [value, () => {}] };
  const storage = { getItemAsync: async key => stored.get(key) ?? null, setItemAsync: async (key, value) => { writes.push([key, value]); stored.set(key, value); }, deleteItemAsync: async key => { stored.delete(key); } };
  const compile = (filename, mocks) => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', filename), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { fetch: fetchImpl, AbortController, setTimeout, clearTimeout, __DEV__: false, URL, Error, Promise, FileReader: FileReaderImpl })(name => { if (!(name in mocks)) throw new Error(`Unexpected import ${name}`); return mocks[name]; }, module, module.exports);
    return module.exports;
  };
  const lifecycle = compile('session-lifecycle.ts', {});
  let auth;
  const launch = { isStoredRefreshToken: value => typeof value === 'string' && !!value };
  const refresh = compile('session-refresh.ts', { 'expo-secure-store': storage, './launch-state': launch, './auth': { nativePost: (...args) => auth.nativePost(...args) } });
  const resources = compile('resource-state.ts', {});
  auth = compile('auth.tsx', { './resource-state': resources, react, 'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) }, 'expo-secure-store': storage, './api': { apiRoot: () => 'https://example.test/api' }, './api-response': { readApiResponse: async response => response.json() }, './launch-state': launch, './session-lifecycle': lifecycle, './session-refresh': refresh });
  return { writes, resources, context: auth.AuthProvider({ children: null }).props.value, stored: key => stored.get(key || 'foodguard.refresh.v1') ?? null, setStored: (key, value) => stored.set(key, value) };
}
const session = { accessToken: 'access', refreshToken: 'refresh', user: { id: 'user-1', role: 'VOLUNTEER', approval: 'APPROVED', verified: true } };
const okSession = () => ({ ok: true, status: 200, json: async () => ({ data: session }) });
const empty = () => ({ ok: true, status: 204 });

test('sign-in network errors use the website connection guidance', async () => {
  const h = harness(async () => { throw new Error('offline'); });
  await assert.rejects(h.context.login('test@example.test', 'password'), /Cannot connect to FoodGuard\. Check your connection and try again\./);
});

test('offline logout removes credentials and reports that revocation was not confirmed', async () => {
  const h = harness(async url => { if (url.endsWith('/login')) return okSession(); throw new Error('offline'); });
  await h.context.login('test@example.test', 'password');
  assert.equal(await h.context.logout(), 'local-only');
  assert.equal(h.stored(), null);
  assert.equal(h.context.getAccessToken(), null);
});

test('normal logout revokes and permits a subsequent login', async () => {
  let revoked = 0;
  const h = harness(async url => { if (url.endsWith('/logout')) { revoked++; return empty(); } return okSession(); });
  await h.context.login('test@example.test', 'password');
  assert.equal(await h.context.logout(), 'revoked');
  assert.equal(revoked, 1);
  assert.equal(h.stored(), null);
  await h.context.login('test@example.test', 'password');
  assert.equal(h.context.getAccessToken(), 'access');
});

test('a refresh completing after logout cannot restore credentials', async () => {
  let finishRefresh, startedRefresh;
  const started = new Promise(resolve => { startedRefresh = resolve; });
  const h = harness(async url => {
    if (url.endsWith('/refresh')) { startedRefresh(); return new Promise(resolve => { finishRefresh = resolve; }); }
    return url.endsWith('/logout') ? empty() : okSession();
  });
  await h.context.login('test@example.test', 'password');
  const refreshing = h.context.restore();
  await started;
  await h.context.logout();
  finishRefresh(okSession());
  await refreshing;
  assert.equal(h.stored(), null);
  assert.equal(h.context.getAccessToken(), null);
});

test('HTTP 530 gives an actionable connection error', async () => {
  const h = harness(async url => url.endsWith('/login') ? okSession() : new Response(null, { status: 530 }));
  await h.context.login('test@example.test', 'password');
  await assert.rejects(h.context.request('/v1/deliveries/summary'), /Cannot connect to FoodGuard.*Retry/);
});

test('a late socket refresh after logout cannot start another refresh', async () => {
  let refreshCalls = 0;
  const h = harness(async url => { if (url.endsWith('/refresh')) refreshCalls++; return url.endsWith('/logout') ? empty() : okSession(); });
  await h.context.login('test@example.test', 'password');
  await h.context.logout();
  await h.context.restore();
  assert.equal(refreshCalls, 0);
  assert.equal(h.context.getAccessToken(), null);
});

test('authenticated profile images are returned as displayable data', async () => {
  class Reader { readAsDataURL() { this.result = 'data:image/jpeg;base64,YQ=='; this.onload(); } }
  const h = harness(async url => url.endsWith('/login') ? okSession() : ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, blob: async () => ({}) }), Reader);
  await h.context.login('test@example.test', 'password');
  assert.equal(await h.context.request('/v1/me/profile/image?width=256'), 'data:image/jpeg;base64,YQ==');
});

test('logout clears the device token and attempts removal for the signed-in owner', async () => {
  let removed = 0;
  const h = harness(async url => { if (url.endsWith('/notifications/devices')) { removed++; return empty(); } return url.endsWith('/logout') ? empty() : okSession(); });
  await h.context.login('test@example.test', 'password');
  h.setStored('foodguard.push.device.v1', JSON.stringify({owner:'user-1',token:'device-token'}));
  assert.equal(await h.context.logout(), 'revoked');
  assert.equal(h.stored('foodguard.push.device.v1'), null);
  assert.equal(removed, 1);
});

test('session generation rejects stale work after logout and same-account login', async () => {
  const h = harness(async url => url.endsWith('/logout') ? empty() : okSession());
  await h.context.login('test@example.test', 'password');
  const generation = h.context.getSessionGeneration();
  assert.equal(h.context.isCurrentSession('user-1', generation), true);
  await h.context.logout();
  await h.context.login('test@example.test', 'password');
  assert.equal(h.context.isCurrentSession('user-1', generation), false);
  assert.equal(h.context.isCurrentSession('user-1', h.context.getSessionGeneration()), true);
});

test('simultaneous expired-token requests share one rotation and retry with its token', async () => {
  let rotations = 0;
  const next = { ...session, accessToken: 'rotated-access', refreshToken: 'rotated-refresh' };
  const h = harness(async (url, options) => {
    if (url.endsWith('/login')) return okSession();
    if (url.endsWith('/refresh')) {
      rotations++;
      await new Promise(resolve => setTimeout(resolve, 5));
      return new Response(JSON.stringify({ data: next }));
    }
    return options.headers.Authorization === 'Bearer rotated-access'
      ? new Response(JSON.stringify({ data: 'current' })) : new Response('{}', { status: 401 });
  });
  await h.context.login('test@example.test', 'password');
  await Promise.all([h.context.request('/v1/me/profile'), h.context.request('/v1/deliveries')]);
  assert.equal(rotations, 1);
  assert.equal(h.stored(), 'rotated-refresh');
  assert.equal(h.writes.filter(([key]) => key === 'foodguard.refresh.v1').length, 2, 'rotation is persisted once, avoiding a second stale foreground credential write');
  assert.equal(h.context.getAccessToken(), 'rotated-access');
});

test('temporary refresh failures preserve the credential and authorized cached content', async () => {
  const h = harness(async url => { if (url.endsWith('/login')) return okSession(); throw new Error('offline'); });
  await h.context.login('test@example.test', 'password');
  const cache = h.resources.resourceState('user-1', h.context.getSessionGeneration(), 'orders');
  cache.replace(['authorized']);
  await h.context.restore();
  assert.equal(h.stored(), 'refresh');
  assert.equal(h.context.getAccessToken(), 'access');
  assert.equal(cache.snapshot().value[0], 'authorized');
  await h.context.logout();
  assert.equal(cache.snapshot().value, undefined);
});

test('refresh access denial immediately removes credentials and private cached content', async () => {
  const h = harness(async url => url.endsWith('/login') ? okSession() : new Response('{}', { status: 401 }));
  await h.context.login('test@example.test', 'password');
  const cache = h.resources.resourceState('user-1', h.context.getSessionGeneration(), 'orders');
  cache.replace(['private']);
  await h.context.restore();
  assert.equal(h.stored(), null);
  assert.equal(h.context.getAccessToken(), null);
  assert.equal(cache.snapshot().value, undefined);
});

test('a rejected old refresh cannot clear a newly accepted session', async () => {
  let rejectRefresh, startedRefresh;
  const started = new Promise(resolve => { startedRefresh = resolve; });
  const h = harness(async url => {
    if (url.endsWith('/refresh')) { startedRefresh(); return new Promise(resolve => { rejectRefresh = resolve; }); }
    return okSession();
  });
  await h.context.login('test@example.test', 'password');
  const refreshing = h.context.restore();
  await started;
  await h.context.accept({ ...session, accessToken: 'new-access', refreshToken: 'new-refresh', user: { ...session.user, id: 'user-2' } });
  rejectRefresh(new Response('{}', { status: 401 }));
  await refreshing;
  assert.equal(h.stored(), 'new-refresh');
  assert.equal(h.context.getAccessToken(), 'new-access');
});

test('an old successful refresh cannot overwrite a newer login', async () => {
  let finishRefresh, startedRefresh, logins = 0;
  const started = new Promise(resolve => { startedRefresh = resolve; });
  const h = harness(async url => {
    if (url.endsWith('/refresh')) { startedRefresh(); return new Promise(resolve => { finishRefresh = resolve; }); }
    if (url.endsWith('/login') && ++logins === 2) return new Response(JSON.stringify({ data: { ...session, accessToken: 'new-access', refreshToken: 'new-refresh' } }));
    return okSession();
  });
  await h.context.login('test@example.test', 'password');
  const refreshing = h.context.restore();
  await started;
  await h.context.login('test@example.test', 'password');
  finishRefresh(okSession());
  await refreshing;
  assert.equal(h.stored(), 'new-refresh');
  assert.equal(h.context.getAccessToken(), 'new-access');
});

test('a refreshed token denied by the server cannot leave a signed-in loading loop', async () => {
  const h = harness(async url => {
    if (url.endsWith('/login')) return okSession();
    if (url.endsWith('/refresh')) return new Response(JSON.stringify({ data: { ...session, accessToken: 'new-access', refreshToken: 'new-refresh' } }));
    return new Response('{}', { status: 401 });
  });
  await h.context.login('test@example.test', 'password');
  await assert.rejects(h.context.request('/v1/me/profile'), /Please sign in again/);
  assert.equal(h.context.getAccessToken(), null);
  assert.equal(h.stored(), null);
});
