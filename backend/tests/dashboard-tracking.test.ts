import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '../src/generated/prisma/client.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { dashboardViewWhere } from '../src/deliveries/repository.js';
import { list } from '../src/deliveries/schemas.js';

// Read-only VALUES relations exercise the real PostgreSQL predicate. No tables,
// accounts, delivery records, schemas or connection settings are changed.
test('tracking and review filters execute against PostgreSQL without losing held custody', {
  skip: process.env.FG_DASHBOARD_TRACKING_DB_TEST !== 'yes', timeout: 30000,
}, async () => {
  const db = getPrisma();
  const samples = Prisma.sql`WITH samples(id,status,use_by) AS (VALUES
    ('assigned','ASSIGNED',clock_timestamp()+interval '1 hour'),
    ('pickup','PICKED_UP',clock_timestamp()+interval '1 hour'),
    ('transit','IN_TRANSIT',clock_timestamp()+interval '1 hour'),
    ('held','HOLD',clock_timestamp()+interval '1 hour'),
    ('expired-held','HOLD',clock_timestamp()-interval '1 hour'),
    ('expired-assigned','ASSIGNED',clock_timestamp()-interval '1 hour'),
    ('cancelled','CANCELLED',clock_timestamp()+interval '1 hour'),
    ('rejected','REJECTED',clock_timestamp()+interval '1 hour'),
    ('completed','DELIVERED',clock_timestamp()+interval '1 hour'),
    ('waiting','AWAITING_CLAIM',clock_timestamp()+interval '1 hour'))`;
  try {
    const tracking = await db.$queryRaw<Array<{id: string}>>(Prisma.sql`${samples} SELECT j.id FROM samples j JOIN samples d USING(id) WHERE true ${dashboardViewWhere('tracking')} ORDER BY j.id`);
    assert.deepEqual(tracking.map(row => row.id), ['assigned', 'held', 'pickup', 'transit']);
    const review = await db.$queryRaw<Array<{id: string}>>(Prisma.sql`${samples} SELECT j.id FROM samples j JOIN samples d USING(id) WHERE true ${dashboardViewWhere('review')} ORDER BY j.id`);
    assert.deepEqual(review.map(row => row.id), ['expired-assigned', 'expired-held', 'held']);
    assert.equal(dashboardViewWhere('active').sql, '');
    assert.equal(dashboardViewWhere('history').sql, '');
    assert.equal(list.parse({ view: 'tracking' }).view, 'tracking');
    assert.equal(list.parse({ view: 'review' }).view, 'review');
  } finally { await disconnectDatabase(); }
});
