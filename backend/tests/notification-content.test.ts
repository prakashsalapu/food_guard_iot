import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notificationContent } from '../src/notifications/content.js';

test('uses authorized participant data in role-specific delivery content', () => {
  const context = { state: 'HEADING_TO_PICKUP', actorName: 'Ravi', donorName: 'Bhanu', category: 'BAKERY', quantity: '50', unit: 'SERVING' };
  assert.equal(notificationContent('delivery-updated', 'DONOR', context)?.title, 'Volunteer Ravi is heading to your pickup location');
  assert.equal(notificationContent('delivery-updated', 'ORPHANAGE', context)?.title, 'Volunteer Ravi is collecting your food from Donor Bhanu');
  assert.equal(notificationContent('delivery-updated', 'VOLUNTEER', context)?.title, 'Collect 50 servings of bakery from Donor Bhanu');
  assert.equal(notificationContent('delivery-updated', 'VOLUNTEER', { state: 'HEADING_TO_PICKUP' })?.title, 'Head to the pickup location');
});

test('distinguishes participants with the same name and preserves anonymous fallbacks', () => {
  const same = { actorName: 'Bhanu', donorName: 'Bhanu', organizationName: 'Bhanu', state: 'HEADING_TO_PICKUP' };
  assert.equal(notificationContent('delivery-updated', 'ORPHANAGE', same)?.title, 'Volunteer Bhanu is collecting your food from Donor Bhanu');
  assert.equal(notificationContent('FOOD_REQUIREMENT_ACCEPTED', 'ORPHANAGE', same)?.title, 'Donor Bhanu has accepted your food request');
  assert.equal(notificationContent('DELIVERY_RECEIPT_CONFIRMED', 'DONOR', same)?.description, 'Bhanu confirmed receipt of the food.');
  assert.equal(notificationContent('delivery-updated', 'DONOR', { state: 'ASSIGNED' })?.title, 'A volunteer accepted the delivery');
});

test('creates contextual content for existing request, donation and delivery states', () => {
  const context = { category: 'BAKERY', quantity: '50', unit: 'SERVING', actorName: 'Ravi' };
  for (const kind of ['DONATION_AVAILABLE', 'DONATION_RESERVED', 'DONATION_CANCELLED', 'DONATION_EXPIRED', 'RESERVATION_CANCELLED', 'FOOD_REQUIREMENT_UPDATED', 'FOOD_REQUIREMENT_PENDING', 'FOOD_REQUIREMENT_CANCELLED', 'FOOD_REQUIREMENT_EXPIRED', 'DELIVERY_AVAILABLE']) {
    const role = kind === 'DELIVERY_AVAILABLE' ? 'VOLUNTEER' : kind === 'DONATION_AVAILABLE' ? 'ORPHANAGE' : 'DONOR';
    assert.ok(notificationContent(kind, role, context), kind);
  }
  for (const state of ['ASSIGNED', 'HEADING_TO_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'AWAITING_CLAIM', 'HOLD', 'RESUMED', 'CANCELLED', 'REJECTED']) {
    assert.ok(notificationContent('delivery-updated', 'DONOR', { ...context, state }), state);
  }
});

for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
  test(`completion content for ${role}`, () => {
    const content = notificationContent('DELIVERY_RECEIPT_CONFIRMED', role);
    assert.equal(content?.title, 'Delivery Completed');
    assert.ok(content?.description);
  });
}
