const assert = require('node:assert/strict');
/* global __dirname */
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

function fixture() {
  const storage = new Map();
  const displayed = [];
  let task;
  const notifications = {
    AndroidImportance: { HIGH: 6, DEFAULT: 5 }, AndroidNotificationVisibility: { PRIVATE: 2 },
    setNotificationChannelAsync: async () => {}, getPermissionsAsync: async () => ({ granted: true }),
    scheduleNotificationAsync: async value => { displayed.push(value); return value.identifier; },
    setNotificationHandler: () => {}, registerTaskAsync: async () => {},
  };
  const dependencies = {
    'react-native': { Platform: { OS: 'android' } },
    'expo-constants': { executionEnvironment: 'standalone', ExecutionEnvironment: { StoreClient: 'store' } },
    'expo-notifications': notifications,
    'expo-task-manager': { defineTask: (_name, callback) => { task = callback; } },
    'expo-secure-store': { getItemAsync: async key => storage.get(key) ?? null, setItemAsync: async (key, value) => { storage.set(key, value); } },
  };
  function load(name) {
    const source = readFileSync(join(__dirname, '../src/lib', name + '.ts'), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', code)(id => {
      if (id === './native-push-data') return load('native-push-data');
      if (!(id in dependencies)) throw new Error('Unexpected native dependency: ' + id);
      return dependencies[id];
    }, module, module.exports);
    return module.exports;
  }
  const api = load('native-notifications');
  const id = 'e6054fdc-cc65-47db-b1a0-7dabb157fd29';
  const push = { eventId: id, notificationId: id, ownerId: id, createdAt: new Date().toISOString(), path: `/volunteer/history/${id}` };
  storage.set('foodguard.push.device.v1', JSON.stringify({ owner: id, token: 'synthetic' }));
  storage.set('foodguard.refresh.v1', 'synthetic-refresh');
  return { api, storage, displayed, task, push };
}
test('foreground and background deliveries of one FCM event display and sound once', async () => {
  const f = fixture();
  await Promise.all([f.api.presentNativePush(f.push), f.task({ data: { notification: null, data: { dataString: JSON.stringify(f.push) } } })]);
  assert.equal(f.displayed.length, 1);
  assert.equal(f.displayed[0].trigger.channelId, 'foodguard-normal-v1');
  assert.equal(await f.api.claimNativeNotificationSound(f.push.ownerId, f.push.eventId), false, 'Socket.IO does not replay the push sound');
});
test('Socket.IO sound before FCM keeps the native banner silent and deduplicates later delivery', async () => {
  const f = fixture();
  assert.equal(await f.api.claimNativeNotificationSound(f.push.ownerId, f.push.eventId), true);
  await f.api.presentNativePush(f.push);
  await f.api.presentNativePush(f.push);
  assert.equal(f.displayed.length, 1);
  assert.equal(f.displayed[0].trigger.channelId, 'foodguard-silent-v1');
});
test('notification preferences and account ownership are enforced by the background task', async () => {
  const f = fixture();
  f.storage.set('foodguard.notification.sound.v1', 'false');
  await f.api.presentNativePush({ ...f.push, severity: 'CRITICAL' });
  assert.equal(f.displayed[0].content.sound, false);
  f.storage.delete('foodguard.push.device.v1');
  await f.api.presentNativePush({ ...f.push, eventId: '888710c8-1beb-4987-8223-90392f492174' });
  assert.equal(f.displayed.length, 1, 'logout prevents subsequent display');
  f.storage.set('foodguard.push.device.v1', JSON.stringify({ owner: 'another-account' }));
  await f.api.presentNativePush({ ...f.push, eventId: '888710c8-1beb-4987-8223-90392f492174' });
  assert.equal(f.displayed.length, 1, 'a switched account cannot see the old account notification');
});
