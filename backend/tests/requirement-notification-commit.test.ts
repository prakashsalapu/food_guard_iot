import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { env } from '../src/config/env.js';
import { markWorkflowChange, transaction, workflowEvents, type Tx } from '../src/donations/repository.js';

test('notification wake occurs after commit and never after transaction failure', { skip: !env.DATABASE_URL }, async () => {
  const db = getPrisma(); const original = db.$transaction;
  let wakes = 0;
  let pushWakes = 0;
  const onWake = () => { wakes++; };
  const onPush = () => { pushWakes++; };
  workflowEvents.on('committed', onWake);
  workflowEvents.on('requirement-committed', onPush);
  try {
    db.$transaction = (async (work: (tx: Tx) => Promise<unknown>) => {
      const tx = {} as Tx;
      await work(tx);
      throw new Error('transaction rolled back');
    }) as unknown as typeof original;
    await assert.rejects(transaction(async tx => { markWorkflowChange(tx, true); return 'result'; }), /rolled back/);
    assert.equal(wakes, 0);
    assert.equal(pushWakes, 0);
    db.$transaction = (async (work: (tx: Tx) => Promise<unknown>) => work({} as Tx)) as unknown as typeof original;
    await transaction(async tx => { markWorkflowChange(tx, true); assert.equal(wakes, 0); assert.equal(pushWakes, 0); return 'result'; });
    assert.equal(wakes, 1);
    assert.equal(pushWakes, 1);
  } finally { workflowEvents.off('committed', onWake); workflowEvents.off('requirement-committed', onPush); db.$transaction = original; await disconnectDatabase(); }
});
