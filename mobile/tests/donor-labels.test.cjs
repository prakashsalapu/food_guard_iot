/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('donor status labels use readable separators', () => {
  const root = path.join(__dirname, '..', 'src');
  const dashboard = fs.readFileSync(path.join(root, 'app/donor/index.tsx'), 'utf8');
  const cards = fs.readFileSync(path.join(root, 'components/foodguard/DonorUI.tsx'), 'utf8');
  assert.match(dashboard, /\{human\(status\)\} · \{count\(status\)\}/u);
  assert.match(cards, /\{human\(lot\.category\)\} · \{human\(lot\.status\)\}/u);
});
