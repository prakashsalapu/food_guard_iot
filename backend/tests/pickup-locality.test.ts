import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickupLocality } from '../src/donations/pickup-locality.js';

test('extracts a coarse locality from a formatted plus-code address', () => {
  assert.equal(pickupLocality('QQPH+4J2, Ravikamatam, Medivada, Andhra Pradesh, 531025, India'), 'Medivada');
  assert.equal(pickupLocality('QQPH+4J2, Ravikamatam, Medivada, Andhra Pradesh 531025, India'), 'Medivada');
});

test('does not expose unstructured addresses, street names or plus codes', () => {
  assert.equal(pickupLocality('123 Main Street, Medivada, Andhra Pradesh, 531025, India'), null);
  assert.equal(pickupLocality('QQPH+4J2, Main Street, Andhra Pradesh, 531025, India'), null);
  assert.equal(pickupLocality('QQPH+4J2, Andhra Pradesh, 531025, India'), null);
  assert.equal(pickupLocality(null), null);
});
