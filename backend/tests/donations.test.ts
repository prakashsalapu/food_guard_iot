import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { createSchema, updateSchema, listSchema, decodeCursor } from '../src/donations/schemas.js';
import { validateFood, assertOwner, publicationDigest } from '../src/donations/service.js';

test('cooked-food declarations cannot exceed the documented refrigerated ceiling', () => {
  const now = new Date('2026-12-19T10:00:00Z');
  const food = { category: 'COOKED', unit: 'KG' as const, quantity: '1', preparedAt: now.toISOString(), useBy: new Date(+now + 24 * 3600000).toISOString() };
  assert.doesNotThrow(() => validateFood(food, now));
  assert.throws(() => validateFood({ ...food, useBy: new Date(+now + 24 * 3600000 + 1).toISOString() }, now));
  assert.throws(() => validateFood({ ...food, category: 'PREPARED_MEALS', useBy: new Date(+now + 48 * 3600000).toISOString() }, now));
  assert.doesNotThrow(() => validateFood({ ...food, category: 'CANNED_FOODS', useBy: new Date(+now + 48 * 3600000).toISOString() }, now));
});
import { effectiveStatus } from '../src/donations/repository.js';
import { inspectImage, MAX_IMAGE_BYTES } from '../src/donations/photos.js';
import { autocompleteAddress, reverseGeocode, roadRoute } from '../src/donations/geocoding.js';
import { env } from '../src/config/env.js';
import { discoverySchema } from '../src/allocation/schemas.js';

const input = { category: 'RICE_BIRYANI', description: 'Vegetable rice', quantity: '12', unit: 'SERVING',
  preparedAt: '2026-01-01T10:00:00+05:30', useBy: '2026-01-01T14:00:00+05:30', allergens: ['UNKNOWN'],
  storageHistory: 'Declared chilled storage', pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Synthetic pickup' };

test('publication fingerprint ignores object property order and detects changed declarations and images', () => {
  const parsed = createSchema.parse(input);
  const digest = publicationDigest(parsed);
  assert.equal(publicationDigest({ ...parsed, pickupPoint: { lng: 77, lat: 12 } }), digest);
  for (const patch of [{ description: 'Different food' }, { allergens: ['MILK'] }, { storageHistory: 'Different storage' }, { photoId: 'd65be29d-88d5-4b64-bbdd-3170abafc355' }])
    assert.notEqual(publicationDigest({ ...parsed, ...patch }), digest);
});

test('accepts omitted and legacy declarations without validating them', () => {
  const { allergens: _allergens, storageHistory: _storageHistory, ...current } = input;
  assert.deepEqual(_allergens, ['UNKNOWN']);
  assert.equal(_storageHistory, 'Declared chilled storage');
  assert.ok(createSchema.safeParse(current).success);
  assert.equal(publicationDigest(createSchema.parse(current)), publicationDigest(createSchema.parse({ ...current, allergens: ['UNKNOWN'], storageHistory: 'UNKNOWN' })));
  assert.ok(createSchema.safeParse({ ...input, allergens: [], storageHistory: '' }).success);
  assert.ok(updateSchema.safeParse({ expectedVersion: 1, description: 'Updated' }).success);
});
test('donation payload uses strict approved fields, units and decimal bounds', () => {
  assert.ok(createSchema.safeParse(input).success);
  for (const changed of [{ status: 'DISTRIBUTED' }, { donorId: 'other' }, { foodName: 'unapproved field' },
    { quantity: '0' }, { quantity: '-1' }, { quantity: '1e3' }, { quantity: '1000000000' }, { quantity: '0.0001' },
    { quantity: 12 }, { unit: 'LITRE' },
    { pickupPoint: { lat: 91, lng: 77 } }, { pickupPoint: { lat: 12, lng: 181 } }, { photoId: 'invalid' },
    { preparedAt: '2026-01-01T10:00:00' }]) assert.equal(createSchema.safeParse({ ...input, ...changed }).success, false);
  assert.equal(updateSchema.safeParse({ expectedVersion: 1 }).success, false);
  assert.equal(updateSchema.safeParse({ expectedVersion: 0, description: 'Changed' }).success, false);
  assert.equal(updateSchema.safeParse({ expectedVersion: 1, quantity: '1.5' }).success, true);
});
test('legacy fields and existing dietary tags remain accepted', () => {
  assert.equal(updateSchema.safeParse({ expectedVersion: 1, category: 'COOKED', foodTags: ['Vegan', 'Nut-Free'] }).success, true);
  const parsed = createSchema.parse({ ...input, foodTags: ['Vegan'] });
  assert.deepEqual(parsed.allergens, ['UNKNOWN']);
  assert.deepEqual(parsed.foodTags, ['Vegan']);
  assert.equal(createSchema.safeParse({ ...input, foodTags: ['Unrecognized'] }).success, false);
  assert.equal(createSchema.safeParse({ ...input, foodTags: ['Vegan', 'Vegan'] }).success, false);
  assert.equal(createSchema.safeParse({ ...input, category: 'COOKED' }).success, true);
});
test('food rules apply UTC offsets, future preparation, expiry and whole servings', () => {
  const now = new Date('2026-01-01T06:00:00Z');
  assert.doesNotThrow(() => validateFood(createSchema.parse(input), now));
  assert.throws(() => validateFood({ ...createSchema.parse(input), quantity: '1.5' }, now));
  assert.doesNotThrow(() => validateFood({ ...createSchema.parse(input), quantity: '1.5', unit: 'KG' }, now));
  for (const changed of [{ preparedAt: '2026-01-01T07:00:00Z' }, { useBy: '2026-01-01T04:00:00Z' },
    { useBy: now.toISOString() }]) assert.throws(() => validateFood({ ...createSchema.parse(input), ...changed }, now));
  assert.equal(effectiveStatus({ status: 'AVAILABLE', use_by: now }, now), 'EXPIRED');
  assert.equal(effectiveStatus({ status: 'RESERVED', use_by: now }, now), 'EXPIRED');
  assert.equal(effectiveStatus({ status: 'DISTRIBUTED', use_by: now }, now), 'DISTRIBUTED');
});
test('donation ownership never grants another donor or administrator a write bypass', () => {
  for (const role of ['DONOR', 'ADMIN'] as const) assert.throws(() => assertOwner('other', { id: 'self', role, approval: 'APPROVED', verified: true }));
});
test('pagination rejects unsupported filters, bounds and malformed cursor data', () => {
  assert.equal(listSchema.parse({}).limit, 25);
  for (const value of [{ limit: 101 }, { limit: 0 }, { status: 'DRAFT' }, { category: 'MEAT' }, { ownerId: 'other' }])
    assert.equal(listSchema.safeParse(value).success, false);
  assert.throws(() => decodeCursor('invalid'));
  assert.throws(() => decodeCursor(Buffer.from(JSON.stringify({ createdAt: 'invalid', id: 'x' })).toString('base64url')));
  const precise = { createdAt: '2026-11-28T12:00:00.123456Z', id: 'd65be29d-88d5-4b64-bbdd-3170abafc355' };
  assert.deepEqual(decodeCursor(Buffer.from(JSON.stringify(precise)).toString('base64url')), precise);
});
test('images use their validated contents, reject corrupt data and oversize, and remove metadata', async () => {
  const jpeg = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ff0000' } }).jpeg().withExif({ IFD0: { Artist: 'Synthetic identifying metadata' } }).toBuffer();
  const clean = await inspectImage(jpeg, 'image/jpeg');
  assert.equal((await sharp(clean).metadata()).exif, undefined);
  const png = await sharp(jpeg).png().toBuffer();
  assert.ok((await inspectImage(png, 'image/png')).length);
  assert.equal((await sharp(await inspectImage(jpeg, 'image/png')).metadata()).format, 'jpeg');
  const webp = await sharp(jpeg).webp().toBuffer();
  for (const mime of ['image/jpeg', 'image/png', 'image/webp']) {
    assert.equal((await sharp(await inspectImage(webp, mime)).metadata()).format, 'png');
  }
  await assert.rejects(inspectImage(Buffer.from('RIFF0000WEBP'), 'image/webp'), { status: 415 });
  await assert.rejects(inspectImage(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg'), { status: 415 });
  await assert.rejects(inspectImage(Buffer.from('<svg/>'), 'image/svg+xml'), { status: 415 });
  await assert.rejects(inspectImage(Buffer.alloc(MAX_IMAGE_BYTES + 1), 'image/png'), { status: 413 });
});

test('Google geocoding preserves location responses and handles missing results and quota', async () => {
  const previousKey = env.GOOGLE_MAPS_SERVER_API_KEY;
  const previousFetch = globalThis.fetch;
  try {
    env.GOOGLE_MAPS_SERVER_API_KEY = undefined;
    await assert.rejects(reverseGeocode({ lat: 12, lng: 77 }), { status: 503 });
    env.GOOGLE_MAPS_SERVER_API_KEY = 'test-only-key';
    globalThis.fetch = async (input, options) => {
      assert.match(String(input), /^https:\/\/geocode\.googleapis\.com\/v4\/geocode\//);
      assert.equal((options?.headers as Record<string, string>)['X-Goog-Api-Key'], 'test-only-key');
      return new Response(JSON.stringify({ results: [{ formattedAddress: 'Village, District', location: { latitude: 12, longitude: 77 }, granularity: 'APPROXIMATE' }] }));
    };
    assert.equal(await reverseGeocode({ lat: 12, lng: 77 }), 'Village, District');
    assert.deepEqual(await autocompleteAddress('Village'), [{ address: 'Village, District', point: { lat: 12, lng: 77 }, reliable: false }]);
    globalThis.fetch = async () => new Response('{}');
    await assert.rejects(reverseGeocode({ lat: 12, lng: 77 }), { status: 422 });
    globalThis.fetch = async () => new Response('{}', { status: 429 });
    await assert.rejects(reverseGeocode({ lat: 12, lng: 77 }), { status: 429 });
  } finally { env.GOOGLE_MAPS_SERVER_API_KEY = previousKey; globalThis.fetch = previousFetch; }
});

test('Google routes returns decoded road geometry, distance and duration', async () => {
  const previousKey = env.GOOGLE_MAPS_SERVER_API_KEY;
  const previousFetch = globalThis.fetch;
  try {
    env.GOOGLE_MAPS_SERVER_API_KEY = 'test-only-key';
    globalThis.fetch = async (input, options) => {
      assert.equal(String(input), 'https://routes.googleapis.com/directions/v2:computeRoutes');
      assert.equal((options?.headers as Record<string, string>)['X-Goog-FieldMask'], 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.navigationInstruction,routes.legs.steps.startLocation,routes.legs.steps.endLocation');
      assert.equal(JSON.parse(String(options?.body)).travelMode, 'DRIVE');
      assert.ok(['en-IN', 'te-IN'].includes(JSON.parse(String(options?.body)).languageCode));
      return new Response(JSON.stringify({ routes: [{ distanceMeters: 1000, duration: '120s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' }, legs: [{ steps: [{ distanceMeters: 100, navigationInstruction: { instructions: 'Turn right', maneuver: 'TURN_RIGHT' }, endLocation: { latLng: { latitude: 12, longitude: 77 } } }] }] }] }));
    };
    const route = await roadRoute({ lat: 12, lng: 77 }, { lat: 13, lng: 78 });
    await roadRoute({ lat: 12, lng: 77 }, { lat: 13, lng: 78 }, 'te-IN');
    assert.equal(route.distanceM, 1000); assert.equal(route.durationSeconds, 120);
    assert.equal(route.steps[0]?.instruction, 'Turn right');
    assert.deepEqual(route.lines[0]?.[0], { lat: 38.5, lng: -120.2 });
    // Google omits the protobuf default distanceMeters when the road distance is zero.
    globalThis.fetch = async () => new Response(JSON.stringify({ routes: [{ duration: '16s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' } }] }));
    const atDestination = await roadRoute({ lat: 12, lng: 77 }, { lat: 12, lng: 77 });
    assert.equal(atDestination.distanceM, 0); assert.equal(atDestination.durationSeconds, 16);
    assert.ok(atDestination.lines[0]!.length >= 2);
    globalThis.fetch = async () => new Response(JSON.stringify({ routes: [] }));
    await assert.rejects(roadRoute({ lat: 12, lng: 77 }, { lat: 13, lng: 78 }), { status: 503 });
  } finally { env.GOOGLE_MAPS_SERVER_API_KEY = previousKey; globalThis.fetch = previousFetch; }
});

test('Indian food types and dietary tags validate for creation, editing and filters', () => {
  const types = ['RICE_BIRYANI', 'MEALS_THALIS', 'BREAKFAST_TIFFINS', 'CURRIES_DAL', 'SNACKS_BAKERY', 'SWEETS_DESSERTS', 'FRUITS_VEGETABLES', 'DAIRY_BEVERAGES', 'GRAINS_GROCERIES', 'OTHER'];
  for (const category of types) {
    assert.equal(createSchema.safeParse({ ...input, category, foodTags: ['Vegetarian', 'Jain Food', 'Homemade'] }).success, true);
    assert.equal(updateSchema.safeParse({ expectedVersion: 1, category, foodTags: ['Non-Vegetarian', 'Cooked Food'] }).success, true);
    assert.equal(listSchema.safeParse({ category }).success, true);
    assert.equal(discoverySchema.safeParse({ category }).success, true);
  }
  for (const foodTags of [['Vegetarian', 'Non-Vegetarian'], ['Vegan', 'Eggetarian'], ['Jain Food', 'Non-Vegetarian']]) {
    assert.equal(createSchema.safeParse({ ...input, foodTags }).success, false);
    assert.equal(updateSchema.safeParse({ expectedVersion: 1, foodTags }).success, false);
  }
  assert.equal(updateSchema.safeParse({ expectedVersion: 1, category: 'COOKED', foodTags: ['Nut-Free'] }).success, true);
});

test('open Indian-type forms normalize to existing database enums', () => {
  assert.equal(createSchema.parse({ ...input, category: 'BREAKFAST_TIFFINS' }).category, 'COOKED');
  assert.equal(createSchema.parse({ ...input, category: 'RICE_BIRYANI' }).category, 'COOKED');
  assert.equal(updateSchema.parse({ expectedVersion: 1, category: 'FRUITS_VEGETABLES' }).category, 'PRODUCE');
  assert.equal(listSchema.parse({ category: 'CURRIES_DAL' }).category, 'COOKED');
});

 test('Routes quota rejection suppresses repeated upstream requests across deliveries', async () => {
  const oldKey = env.GOOGLE_MAPS_SERVER_API_KEY, oldFetch = globalThis.fetch;
  let calls = 0;
  try {
    env.GOOGLE_MAPS_SERVER_API_KEY = 'test-only-key';
    globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }), { status: 429 }); };
    await assert.rejects(roadRoute({ lat: 12, lng: 77 }, { lat: 13, lng: 78 }), { status: 429 });
    await assert.rejects(roadRoute({ lat: 14, lng: 77 }, { lat: 15, lng: 78 }), { status: 429 });
    assert.equal(calls, 1);
  } finally { env.GOOGLE_MAPS_SERVER_API_KEY = oldKey; globalThis.fetch = oldFetch; }
});
