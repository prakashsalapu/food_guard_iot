import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { canManageDevice, validDeviceCode } from '../src/lib/monitoring-display.ts';

test('Devices has its own monitoring screen instead of the delivery route', () => {
  const source = readFileSync(new URL('../src/app/volunteer/monitoring.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /export\s*\{\s*default\s*\}\s*from\s*['"]\.\/delivery['"]/);
  assert.match(source, /Device monitoring/);
  assert.doesNotMatch(source, /<DeliveryMap/);
});

test('device management remains limited to permitted assigned deliveries and valid codes', () => {
  assert.equal(canManageDevice(undefined), false);
  assert.equal(canManageDevice({ status: 'ASSIGNED', permittedActions: ['pickup'] }), true);
  assert.equal(canManageDevice({ status: 'ASSIGNED', permittedActions: [] }), false);
  assert.equal(canManageDevice({ status: 'PICKED_UP', permittedActions: ['pickup'] }), false);
  assert.equal(validDeviceCode(' device-1 '), true);
  assert.equal(validDeviceCode('bad code'), false);
  assert.equal(validDeviceCode('a'.repeat(81)), false);
});
