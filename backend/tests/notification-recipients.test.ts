import assert from 'node:assert/strict';
import { test } from 'node:test';
import { event, type Job } from '../src/deliveries/repository.js';
import { transaction, workflowEvents, type Tx } from '../src/donations/repository.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { ownsNotification } from '../src/notifications/socket.js';

test('delivery progress excludes the actor; receipt reaches only the donor and assigned volunteer', async () => {
  const notifications: Array<{ owner_id: string; kind: string; event_id: string }> = [];
  const sockets: Array<{ destination: string; payload: { type: string } }> = [];
  let status = 'IN_TRANSIT';
  const tx = {
    auditLog: { create: async () => ({ id: status === 'DELIVERED' ? 'receipt-event' : 'progress-event' }) },
    notification: { createMany: async ({ data }: { data: typeof notifications }) => { notifications.push(...data); } },
    delivery: { findUniqueOrThrow: async () => ({ id: 'delivery', version: 1, status, checklist: {}, pickup_at: null, completed_at: status === 'DELIVERED' ? new Date() : null }) },
    outbox: { create: async ({ data }: { data: (typeof sockets)[number] }) => { sockets.push(data); } },
  } as unknown as Tx;
  const job = { id: 'delivery', status: 'PICKED_UP', donation: { donor_id: 'donor' }, orphanage_id: 'orphanage', volunteer_id: 'volunteer' } as Job;
  await event(tx, job, 'volunteer', 'trace', 'delivery-updated', 'In transit', 'IN_TRANSIT');
  assert.deepEqual(notifications.map(n => [n.owner_id, n.kind]), [['donor', 'delivery-updated'], ['orphanage', 'delivery-updated']]);
  notifications.length = 0;
  status = 'DELIVERED';
  await event(tx, job, 'orphanage', 'trace', 'delivery-updated', 'Receipt confirmed', 'DELIVERED');
  assert.deepEqual(notifications.map(n => [n.owner_id, n.kind]), [['donor', 'DELIVERY_RECEIPT_CONFIRMED'], ['volunteer', 'DELIVERY_RECEIPT_CONFIRMED']]);
  notifications.length = 0;
  await event(tx, job, 'volunteer', 'trace', 'delivery-updated', 'Supervised receipt confirmed', 'DELIVERED');
  assert.deepEqual(notifications.map(n => [n.owner_id, n.kind]), [['donor', 'DELIVERY_RECEIPT_CONFIRMED'], ['volunteer', 'DELIVERY_RECEIPT_CONFIRMED']]);
  assert.ok(sockets.every(s => s.destination === 'delivery:delivery' && s.payload.type === 'delivery-updated'));
});

test('socket notification ownership requires both current principal and socket owner', () => {
  assert.equal(ownsNotification('donor', 'donor', 'donor'), true);
  assert.equal(ownsNotification('donor', 'volunteer', 'donor'), false);
  assert.equal(ownsNotification('donor', 'donor', 'orphanage'), false);
  assert.equal(ownsNotification('donor', undefined, 'donor'), false);
});

test('committed delivery notifications wake push but location-only updates do not', async () => {
  const db = getPrisma(); const original = db.$transaction; let wakes = 0;
  const listener = () => { wakes++; }; workflowEvents.on('requirement-committed', listener);
  const tx = {
    auditLog: { create: async () => ({ id: 'event' }) }, notification: { createMany: async () => ({ count: 2 }) },
    delivery: { findUniqueOrThrow: async () => ({ id: 'delivery', version: 1, status: 'IN_TRANSIT', checklist: {}, pickup_at: null, completed_at: null }) },
    outbox: { create: async () => ({}) },
  } as unknown as Tx;
  const job = { id: 'delivery', status: 'PICKED_UP', donation: { donor_id: 'donor' }, orphanage_id: 'orphanage', volunteer_id: 'volunteer' } as Job;
  try {
    db.$transaction = (async (work: (value: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
    await transaction(value => event(value, job, 'volunteer', 'trace', 'delivery-updated', 'In transit', 'IN_TRANSIT'));
    assert.equal(wakes, 1);
    await transaction(value => event(value, job, 'volunteer', 'trace', 'location-updated', 'Position updated', 'IN_TRANSIT'));
    assert.equal(wakes, 1);
  } finally { workflowEvents.off('requirement-committed', listener); db.$transaction = original; await disconnectDatabase(); }
});
