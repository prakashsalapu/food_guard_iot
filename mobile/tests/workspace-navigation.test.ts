import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showDonorDiscovery, unreadBadge, workspaceGreeting, workspaceHome, workspaceTabActive, workspaceTabs } from '../src/lib/workspace-navigation.ts';
test('donor requests open discovery and retain access to allocations and tracking', () => {
  assert.equal(showDonorDiscovery('requests', false), true);
  assert.equal(showDonorDiscovery('requests', true), false);
  assert.equal(showDonorDiscovery('tracking', false), false);
});
test('workspace tabs preserve role destinations and select filtered views independently', () => {
  const donor = workspaceTabs.DONOR;
  assert.equal(workspaceTabActive(donor[1], '/donor/activity', { view: 'requests' }), true);
  assert.equal(workspaceTabActive(donor[3], '/donor/activity', { view: 'requests' }), false);
  assert.equal(workspaceTabActive(donor[3], '/donor/activity', { view: 'tracking' }), true);
  const admin = workspaceTabs.ADMIN;
  assert.equal(workspaceTabActive(admin[2], '/admin/records', { kind: 'donations' }), true);
  assert.equal(workspaceTabActive(admin[3], '/admin/records', { kind: 'donations' }), false);
  assert.equal(workspaceTabs.VOLUNTEER[3].href, '/volunteer/monitoring');
});
test('unread badges show only positive valid counts and cap their display', () => {
  assert.equal(unreadBadge(0), undefined);
  assert.equal(unreadBadge(undefined), undefined);
  assert.equal(unreadBadge(-1), undefined);
  assert.equal(unreadBadge(1.5), undefined);
  assert.equal(unreadBadge(3), '3');
  assert.equal(unreadBadge(100), '99+');
});
test('all role home routes share greeting boundaries and exclude every nested route', () => {
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const) {
    assert.equal(workspaceGreeting(role, 5), 'Good Morning');
    assert.equal(workspaceGreeting(role, 11), 'Good Morning');
    assert.equal(workspaceGreeting(role, 12), 'Good Afternoon');
    assert.equal(workspaceGreeting(role, 17), 'Good Evening');
    assert.equal(workspaceGreeting(role, 2), 'Good Evening');
    const home = '/' + role.toLowerCase();
    assert.equal(workspaceHome(role, home), true);
    assert.equal(workspaceHome(role, home + '/'), true);
    for (const screen of ['profile','notifications','delivery','records','requests','create','tasks','settings','detail']) assert.equal(workspaceHome(role, home + '/' + screen), false);
  }
});
