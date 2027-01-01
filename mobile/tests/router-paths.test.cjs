/* global __dirname */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { getRoutes } = require('expo-router/build/getRoutes');
const { getReactNavigationConfig } = require('expo-router/build/getReactNavigationConfig');
const { getStateFromPath } = require('expo-router/build/fork/getStateFromPath');

test('donor navigation identifies the selected activity view', async () => {
  const { donorTabSelected } = await import('../src/lib/routes.ts');
  assert.equal(donorTabSelected('/donor/activity?view=requests', '/donor/activity', 'requests'), true);
  assert.equal(donorTabSelected('/donor/activity?view=tracking', '/donor/activity', 'requests'), false);
  assert.equal(donorTabSelected('/donor/activity?view=tracking', '/donor/activity', 'tracking'), true);
  assert.equal(donorTabSelected('/donor', '/donor', undefined), true);
});

test('notification pages retain the newest copy of each item', async () => {
  const { mergeNotificationPages } = await import('../src/lib/routes.ts');
  assert.deepEqual(mergeNotificationPages([{ id: 'a', read: true }], [{ id: 'a', read: false }, { id: 'b', read: false }]), [{ id: 'a', read: true }, { id: 'b', read: false }]);
});

test('the orphanage home URL matches its index screen', async () => {
  const { orphanageHome } = await import('../src/lib/routes.ts');
  const root = path.resolve(__dirname, '../src/app');
  function files(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? files(path.join(dir, item.name)) : [path.join(dir, item.name)]); }
  const context = () => ({ default: () => null });
  context.keys = () => files(root).filter(file => /\.[jt]sx?$/.test(file)).map(file => './' + path.relative(root, file).replaceAll('\\', '/'));
  const tree = getRoutes(context, { platform: 'android', importMode: 'lazy' });
  const state = getStateFromPath(orphanageHome, getReactNavigationConfig(tree, true));
  assert.equal(state.routes[0].name, 'orphanage');
  assert.equal(state.routes[0].state.routes[0].name, 'index');
  assert.equal(getStateFromPath('/orphanage/index', getReactNavigationConfig(tree, true)).routes[0].name, '+not-found');
  for (const role of ['donor', 'orphanage', 'volunteer']) {
    const notificationState = getStateFromPath(`/${role}/notifications`, getReactNavigationConfig(tree, true));
    assert.equal(notificationState.routes[0].name, role);
    assert.equal(notificationState.routes[0].state.routes[0].name, 'notifications');
  }
  for (const route of ['request', 'delivery']) {
    const detail = getStateFromPath(`/donor/${route}?id=example`, getReactNavigationConfig(tree, true));
    assert.equal(detail.routes[0].name, 'donor');
    assert.equal(detail.routes[0].state.routes[0].name, route);
    assert.equal(detail.routes[0].state.routes[0].params.id, 'example');
  }
  const monitoring = getStateFromPath('/volunteer/monitoring', getReactNavigationConfig(tree, true));
  assert.equal(monitoring.routes[0].name, 'volunteer');
  assert.equal(monitoring.routes[0].state.routes[0].name, 'monitoring');
});
