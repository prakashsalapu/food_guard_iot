/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { EventEmitter } = require('node:events');

function harness(initialState = 'active') {
  const socket = new EventEmitter();
  const timers = new Map();
  let connects = 0, options, cleanup, stateChange, finishRefresh;
  let token = 'old';
  socket.connect = () => { connects++; };
  socket.disconnect = () => { socket.emit('disconnect', 'io client disconnect'); };
  const app = { currentState: initialState, addEventListener: (_event, callback) => { stateChange = callback; return { remove() {} }; } };
  const react = { createContext: () => ({}), useContext() {}, useEffect: work => { cleanup = work(); }, useState: value => [value, () => {}] };
  const mocks = { react, 'react/jsx-runtime': { jsx: () => null }, 'react-native': { AppState: app }, 'socket.io-client': { io: (_url, value) => { options = value; return socket; } }, './api': { apiRoot: () => 'https://example.test/api' }, './session-lifecycle': { reconnectDelay: base => base }, './auth': { useAuth: () => ({ user: { id: 'owner' }, getAccessToken: () => token, invalidateSession() {}, restore: () => new Promise(resolve => { finishRefresh = () => { token = 'new'; resolve(); }; }) }) } };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/realtime.tsx'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { URL, setTimeout: (callback, delay) => { const id = {}; timers.set(id, { callback, delay }); return id; }, clearTimeout: id => timers.delete(id) })(name => mocks[name], module, module.exports);
  module.exports.RealtimeProvider({ children: null });
  return { socket, timers, options, connects: () => connects, cleanup: () => cleanup(), finish: () => finishRefresh(), state: value => { app.currentState = value; stateChange(value); }, tick: () => { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.callback(); return timer.delay; } };
}

test('transport failures have one bounded retry owner and release timers on background/unmount', () => {
  const h = harness();
  assert.equal(h.options.reconnection, false);
  assert.equal(h.connects(), 1);
  for (let attempt = 0; attempt < 7; attempt++) {
    h.socket.emit('connect_error', new Error('websocket error'));
    h.socket.emit('disconnect', 'transport close');
    assert.equal(h.timers.size, 1);
    assert.equal(h.tick(), Math.min(30000, 3000 * 2 ** attempt));
  }
  h.socket.emit('disconnect', 'io server disconnect');
  h.state('background');
  assert.equal(h.timers.size, 0);
  h.state('active');
  h.socket.emit('disconnect', 'transport close');
  h.cleanup();
  assert.equal(h.timers.size, 0);
  assert.equal(h.socket.listenerCount('connect_error'), 0);
});

test('a refresh resolving after backgrounding does not reconnect the socket', async () => {
  const h = harness();
  h.options.auth(() => {});
  h.socket.emit('connect_error', new Error('UNAUTHENTICATED'));
  h.state('background');
  h.finish();
  await Promise.resolve();
  assert.equal(h.connects(), 1);
  assert.equal(h.timers.size, 0);
  h.state('active');
  assert.equal(h.connects(), 2);
  h.cleanup();
});

test('a session accepted in background waits for foreground before connecting', () => {
  const h = harness('background');
  assert.equal(h.connects(), 0);
  h.state('active');
  assert.equal(h.connects(), 1);
  h.cleanup();
});
