import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDatabaseEnvironment } from '../src/config/database-env.js';
import { geographyPoint, nearbyProfilesQuery } from '../src/database/geography.js';

test('database configuration supports offline liveness and bounded pool defaults', () => {
  assert.equal(parseDatabaseEnvironment({}).DATABASE_URL, undefined);
  assert.equal(parseDatabaseEnvironment({}).DATABASE_POOL_MAX, 10);
  assert.throws(() => parseDatabaseEnvironment({ DATABASE_POOL_MAX: '0' }));
});

test('invalid connection inputs are rejected without including credentials', () => {
  const secret = 'private-value';
  assert.throws(() => parseDatabaseEnvironment({ DATABASE_URL: `https://user:${secret}@host/db` }),
    (error: unknown) => error instanceof Error && !error.message.includes(secret));
  assert.throws(() => parseDatabaseEnvironment({ DATABASE_URL: '' }));
});

test('shadow database cannot reuse application name across host or user aliases', () => {
  assert.throws(() => parseDatabaseEnvironment({
    DATABASE_URL: 'postgresql://runtime@pooler/foodguard_dev',
    SHADOW_DATABASE_URL: 'postgresql://migration@direct/foodguard_dev',
  }));
  assert.throws(() => parseDatabaseEnvironment({
    DIRECT_URL: 'postgresql://migration@host/foodguard_dev',
    SHADOW_DATABASE_URL: 'postgresql://migration@host/foodguard%5Fdev',
  }));
  assert.doesNotThrow(() => parseDatabaseEnvironment({
    DATABASE_URL: 'postgresql://runtime@host/foodguard_dev',
    SHADOW_DATABASE_URL: 'postgresql://migration@host/foodguard_shadow',
  }));
});

test('point construction binds longitude first with WGS84 geography', () => {
  const point = geographyPoint({ lat: 12.5, lng: 77.25 });
  assert.deepEqual(point.values, [77.25, 12.5]);
  assert.match(point.text, /ST_SetSRID.*4326.*geography/);
  for (const point of [{ lat: 91, lng: 0 }, { lat: 0, lng: -181 }, { lat: NaN, lng: 0 }, { lat: 0, lng: Infinity }]) {
    assert.throws(() => geographyPoint(point));
  }
});

test('nearby matching binds inputs and filters role, approval and remaining capacity', () => {
  const query = nearbyProfilesQuery({ point: { lat: 12, lng: 77 }, role: 'ORPHANAGE', unit: 'KG', quantity: '12.500' });
  assert.ok(query.values.includes(5000));
  assert.ok(query.values.includes('12.500'));
  assert.match(query.text, /ST_DWithin/);
  assert.match(query.text, /c.maximum - c.reserved/);
  assert.match(query.text, /u.approval='APPROVED' OR \(u.approval='PENDING' AND u.verified_at IS NOT NULL\)/);
  assert.doesNotMatch(query.text, /12\.500/);
  assert.match(query.text, /round\(ST_Distance/);
});

test('volunteer matching excludes occupied volunteers and invalid external inputs', () => {
  const input = { point: { lat: 12, lng: 77 }, role: 'VOLUNTEER', unit: 'SERVING', quantity: '2' };
  const query = nearbyProfilesQuery(input);
  assert.match(query.text, /p.available AND NOT EXISTS/);
  assert.match(query.text, /'HOLD'/);
  for (const invalid of [{ radiusM: -1 }, { quantity: '2.5' }, { quantity: "1'; DROP TABLE users;--" }, { role: 'ADMIN' }, { limit: 101 }]) {
    assert.throws(() => nearbyProfilesQuery({ ...input, ...invalid }));
  }
});
