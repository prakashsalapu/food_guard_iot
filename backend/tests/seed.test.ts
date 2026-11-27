import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSeedTarget } from '../prisma/seed.js';

const settings = {
  NODE_ENV: 'development',
  DEV_SEED_PASSWORD: 'fictional-test-only-password',
  DEV_SEED_DATABASE_HOST: 'db.dev.example.invalid',
  DEV_SEED_DATABASE_NAME: 'foodguard_dev',
  DATABASE_URL: 'postgresql://fixture:fixture@db.dev.example.invalid/foodguard_dev',
};

test('seed target requires an exact development host and database name', () => {
  assert.doesNotThrow(() => assertSeedTarget(settings));
  assert.throws(() => assertSeedTarget({ ...settings, DEV_SEED_DATABASE_HOST: 'other.example.invalid' }));
  assert.throws(() => assertSeedTarget({ ...settings, DEV_SEED_DATABASE_NAME: 'other_dev' }));
});

test('seed rejects production labels, missing password and oversized bcrypt inputs', () => {
  assert.throws(() => assertSeedTarget({ ...settings, NODE_ENV: 'production' }));
  assert.throws(() => assertSeedTarget({ ...settings, DEV_SEED_PASSWORD: '' }));
  assert.throws(() => assertSeedTarget({ ...settings, DEV_SEED_PASSWORD: 'x'.repeat(73) }));
  assert.throws(() => assertSeedTarget({ ...settings, DATABASE_URL: 'postgresql://fixture:fixture@db.prod.example.invalid/foodguard_dev', DEV_SEED_DATABASE_HOST: 'db.prod.example.invalid' }));
});
