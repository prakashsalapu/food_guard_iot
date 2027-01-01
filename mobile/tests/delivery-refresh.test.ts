import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPreparePickup, createDeliveryMutationGate, deliveryPrimaryAction, refreshCommittedDelivery } from '../src/lib/delivery-refresh.ts';

test('same-frame delivery submissions are excluded and failures release the action', async () => {
  const gate = createDeliveryMutationGate();
  let calls = 0;
  const mutate = async () => {
    if (!gate.acquire()) return;
    try { calls++; await Promise.resolve(); throw new Error('network failure'); }
    finally { gate.release(); }
  };
  await Promise.allSettled([mutate(), mutate(), mutate()]);
  assert.equal(calls, 1);
  assert.equal(gate.busy, false);
  await assert.rejects(mutate(), /network failure/);
  assert.equal(calls, 2);
});

test('post-command refresh applies only the current delivery and session', async () => {
  const applied: string[] = [];
  await refreshCommittedDelivery('job', async () => ({ data: { id: 'job', status: 'DELIVERED' } }), () => true, value => applied.push(value.data.status));
  await refreshCommittedDelivery('job', async () => ({ data: { id: 'other', status: 'DELIVERED' } }), () => true, value => applied.push(value.data.status));
  await refreshCommittedDelivery('job', async () => ({ data: { id: 'job', status: 'PICKED_UP' } }), () => false, value => applied.push(value.data.status));
  assert.deepEqual(applied, ['DELIVERED']);
});


test('delivery actions follow confirmed arrival and backend permissions', () => {
  assert.equal(deliveryPrimaryAction(['heading', 'release']), 'pickup-arrival');
  assert.equal(deliveryPrimaryAction(['pickup', 'release']), 'pickup-arrival');
  assert.equal(deliveryPrimaryAction(['pickup', 'release'], 'pickup'), 'pickup');
  assert.equal(deliveryPrimaryAction(['transit', 'hold']), 'transit');
  assert.equal(deliveryPrimaryAction(['volunteer-receipt', 'hold']), 'destination-arrival');
  assert.equal(deliveryPrimaryAction(['volunteer-receipt', 'hold'], 'dropoff'), 'receipt');
  assert.equal(deliveryPrimaryAction(['manual-resume']), undefined);
});

test('pickup checklist can be prepared before arrival without granting pickup', () => {
  assert.equal(canPreparePickup(['heading']), true);
  assert.equal(canPreparePickup(['pickup']), true);
  assert.equal(canPreparePickup(['transit']), false);
  assert.equal(deliveryPrimaryAction(['heading']), 'pickup-arrival');
  assert.equal(deliveryPrimaryAction(['pickup']), 'pickup-arrival');
  assert.equal(deliveryPrimaryAction(['pickup'], 'pickup'), 'pickup');
});
