import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoService, type ImageProvider } from '../src/donations/photos.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import type { Tx } from '../src/donations/repository.js';
import type { Principal } from '../src/auth/middleware.js';

test('volunteer photo reads require owned delivery or exact claim eligibility before media download', async () => {
  const db = getPrisma(), original = db.$transaction;
  let allowed = true, linked = true, downloads = 0, sql = '';
  const tx = {
    photo: { findUnique: async () => ({ donor_id: 'donor', private_asset_key: 'private-food-image', verified_type: 'image/png', donations: linked ? [{ id: 'donation' }] : [] }) },
    $queryRaw: async (query: { sql: string; values: unknown[] }) => { sql = query.sql; assert.ok(query.values.includes('volunteer')); assert.ok(query.values.includes('photo')); return allowed ? [{ id: 'delivery' }] : []; },
  } as unknown as Tx;
  db.$transaction = (async (work: (tx: Tx) => Promise<unknown>) => work(tx)) as typeof original;
  const provider: ImageProvider = { upload: async () => {}, destroy: async () => {}, download: async () => { downloads++; return Buffer.from('image'); } };
  const principal: Principal = { id: 'volunteer', role: 'VOLUNTEER', approval: 'APPROVED', verified: false };
  try {
    const result = await photoService(provider).read(principal, 'photo');
    assert.equal(result.mime, 'image/png'); assert.equal(downloads, 1);
    for (const guard of ['j.volunteer_id=', "j.status='AWAITING_CLAIM'", 'p.available', 'd.use_by>clock_timestamp()', 'ST_DWithin', 'NOT EXISTS']) assert.ok(sql.includes(guard), guard);
    allowed = false;
    await assert.rejects(photoService(provider).read(principal, 'photo'), { status: 403 });
    assert.equal(downloads, 1, 'unauthorized photos never reach the image provider');
    linked = false;
    await assert.rejects(photoService(provider).read(principal, 'photo'), { status: 403 });
    assert.equal(downloads, 1);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});
