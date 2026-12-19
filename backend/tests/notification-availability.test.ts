import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detail } from '../src/deliveries/service.js';
import { AuthError } from '../src/auth/service.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { env } from '../src/config/env.js';
import type { Tx } from '../src/donations/repository.js';

test('only a notified volunteer receives a sanitized unavailable delivery summary', { skip: !env.DATABASE_URL }, async () => {
  const db = getPrisma();
  const original = db.$transaction;
  let notified = true;
  const donation = { donor_id: 'donor', category: 'COOKED', description: 'Food', quantity: { toString: () => '2' }, unit: 'KG', use_by: new Date(Date.now() + 60000), photo_id: null, food_tags: [], allergens: [], prepared_at: new Date(), pickup_address: 'private address' };
  const tx = {
    $queryRaw: async (query: TemplateStringsArray | { text: string }) => {
      const sql = 'text' in query ? query.text : query.join('?');
      if (sql.includes('SELECT u.role, u.approval')) return [{ role: 'VOLUNTEER', approval: 'APPROVED', verified_at: new Date(), user_id: 'recipient', expires_at: new Date(Date.now() + 60000) }];
      return [];
    },
    delivery: { findUnique: async () => ({ id: 'task', status: 'ASSIGNED', version: 2, volunteer_id: 'other', orphanage_id: 'organization', pickup_at: null, donation, request: {} }) },
    notification: { count: async () => notified ? 1 : 0 },
  } as unknown as Tx;
  db.$transaction = (async (work: (tx: Tx) => Promise<unknown>) => work(tx)) as unknown as typeof original;
  try {
    const actor = { id: 'recipient', sessionId: 'session', role: 'VOLUNTEER' as const, approval: 'APPROVED' as const, verified: true };
    const result = await detail(actor, 'task', 'trace');
    assert.equal('availability' in result && result.availability, 'ALREADY_ASSIGNED');
    assert.equal('pickupAddress' in result, false);
    assert.equal('volunteer' in result, false);
    notified = false;
    await assert.rejects(detail(actor, 'task', 'trace'), (error: unknown) => error instanceof AuthError && error.status === 403);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});
