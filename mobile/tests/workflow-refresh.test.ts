import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { subscribeWorkflowRefresh } from '../src/lib/workflow-refresh.ts';

test('a screen attaching after connection reconciles missed events once', async () => {
  const socket = Object.assign(new EventEmitter(), { connected: true });
  let refreshes = 0;
  const stop = subscribeWorkflowRefresh(socket, 'owner', () => { refreshes++; }, 5);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(refreshes, 1);
  stop();
  assert.equal(socket.listenerCount('connect'), 0);
});

test('focused workflow updates coalesce, ignore other owners and clean up', async () => {
  const socket = new EventEmitter();
  let refreshes = 0;
  const stop = subscribeWorkflowRefresh(socket, 'owner', () => { refreshes++; }, 5);
  socket.emit('delivery-updated', { ownerId: 'other' });
  socket.emit('location-updated', { ownerId: 'owner' });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(refreshes, 0);
  socket.emit('delivery-updated', { ownerId: 'owner' });
  socket.emit('notification-created', { ownerId: 'owner' });
  socket.emit('availability-changed');
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(refreshes, 1);
  socket.emit('connect');
  stop();
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(refreshes, 1);
  assert.equal(socket.listenerCount('delivery-updated'), 0);
});
