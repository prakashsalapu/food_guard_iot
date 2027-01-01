/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateDonation, type DonationValues } from '../src/lib/donation-validation.ts';
const now = Date.parse('2026-01-02T12:00:00Z');
const valid: DonationValues = { description: 'Food', category: 'COOKED', quantity: '5', unit: 'SERVING', foodTags: [], preparedAt: '2026-01-02T11:00:00Z', useBy: '2026-01-02T15:00:00Z', pickupAddress: 'Address', pickupPoint: { lat: 17, lng: 78 } };
test('accepts valid donation and enforces web quantity, safety and location rules', () => {
  assert.deepEqual(validateDonation(valid, now), {});
  assert.ok(validateDonation({ ...valid, quantity: '1.5' }, now).quantity);
  assert.ok(validateDonation({ ...valid, useBy: '2026-01-04T12:00:00Z' }, now).useBy);
  assert.ok(validateDonation({ ...valid, foodTags: ['Vegan', 'Non-Vegetarian'] }, now).foodTags);
  assert.ok(validateDonation({ ...valid, pickupPoint: null }, now).pickupPoint);
});
