import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshRouteLocation, parseRoadRoute, routeArrival, trackingLocationLive } from '../src/lib/road-route.ts';
import { contactLinks } from '../src/lib/contact-links.ts';
const fix = '2026-01-01T12:00:00.000Z';
const now = Date.parse(fix) + 1000;
const raw = { source: 'volunteer', destination: 'pickup', distanceM: 2000, durationSeconds: 300, calculatedAt: fix, locationCapturedAt: fix, lines: [[{ lat: 12, lng: 77 }, { lat: 12.1, lng: 77.1 }]] };
test('route data rejects mismatched destination and malformed coordinates', () => {
  assert.ok(parseRoadRoute(raw, 'pickup', fix));
  assert.equal(parseRoadRoute(raw, 'dropoff', fix), null);
  assert.equal(parseRoadRoute({ ...raw, lines: [[{ lat: 100, lng: 0 }]] }, 'pickup', fix), null);
  assert.equal(parseRoadRoute({ ...raw, locationCapturedAt: '2025-12-31T23:00:00Z' }, 'pickup', fix), null);
});
test('arrival and route requests require a fresh location', () => {
  const route = parseRoadRoute(raw, 'pickup', fix);
  assert.equal(routeArrival(route, now), Date.parse(fix) + 300000);
  assert.equal(routeArrival(route, Date.parse(fix) + 60000), null);
  assert.equal(freshRouteLocation({ capturedAt: fix, stale: false, accuracyM: 10 }, now), true);
  assert.equal(freshRouteLocation({ capturedAt: fix, stale: true, accuracyM: 10 }, now), false);
  assert.equal(freshRouteLocation({ capturedAt: fix, stale: false, accuracyM: 101 }, now), false);
  assert.equal(freshRouteLocation({ capturedAt: fix, stale: false, accuracyM: 53.28 }, now), true);
});
test('contact links accept phone numbers and avoid unsafe or ambiguous messaging URLs', () => {
  assert.deepEqual(contactLinks('98765 43210'), { call: 'tel:9876543210', whatsapp: 'https://wa.me/919876543210' });
  assert.deepEqual(contactLinks('1234567'), { call: 'tel:1234567', whatsapp: null });
  assert.equal(contactLinks('tel:1234567'), null);
});
test('route timing tolerates an 11-second clock difference but rejects over 30 seconds', () => {
  const route = parseRoadRoute(raw, 'pickup', fix);
  assert.equal(routeArrival(route, Date.parse(fix) - 11000), Date.parse(fix) + 300000);
  assert.equal(routeArrival(route, Date.parse(fix) - 30001), null);
});

test('fresh progress keeps a short-route ETA live after its original arrival estimate', () => {
  const short = parseRoadRoute({ ...raw, durationSeconds: 10 }, 'pickup', fix);
  const later = Date.parse(fix) + 15000;
  assert.equal(routeArrival(short, later, 5), later + 5000);
  assert.equal(routeArrival(short, later, 0), later);
  assert.equal(routeArrival(short, Date.parse(fix) + 60000, 5), null);
  assert.equal(routeArrival(short, later, -1), null);
  assert.equal(routeArrival(short, later, Number.NaN), null);
});

test('a fresh authorized cached GPS fix stays live during a temporary read failure', () => {
  const point = { capturedAt: fix, stale: false, accuracyM: 10 };
  assert.equal(trackingLocationLive(point, false, now), true);
  assert.equal(trackingLocationLive(point, true, now), false);
  assert.equal(trackingLocationLive(point, false, Date.parse(fix) + 55000), false);
  assert.equal(trackingLocationLive(null, false, now), false);
});
