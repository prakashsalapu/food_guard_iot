/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('nearby discovery retains the web empty state and a separate filtered empty state', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/app/orphanage/nearby.tsx'), 'utf8');
  assert.match(screen, /No donations nearby/);
  assert.match(screen, /There are no eligible food donations within 5 km right now\. Please check again later\./);
  assert.match(screen, /No matching donations\. Check your filters and registered location\./);
});
