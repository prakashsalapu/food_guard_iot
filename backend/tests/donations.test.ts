import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { createSchema, updateSchema, listSchema, decodeCursor } from '../src/donations/schemas.js';
import { validateFood, assertOwner } from '../src/donations/service.js';
import { effectiveStatus } from '../src/donations/repository.js';
import { inspectImage, MAX_IMAGE_BYTES } from '../src/donations/photos.js';

const input = { category: 'COOKED', description: 'Vegetable rice', quantity: '12', unit: 'SERVING',
  preparedAt: '2026-01-01T10:00:00+05:30', useBy: '2026-01-01T14:00:00+05:30', allergens: ['UNKNOWN'],
  storageHistory: 'Declared chilled storage', pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Synthetic pickup' };
test('donation payload uses strict approved fields, units and decimal bounds', () => {
  assert.ok(createSchema.safeParse(input).success);
  for (const changed of [{ status: 'DISTRIBUTED' }, { donorId: 'other' }, { foodName: 'unapproved field' },
    { quantity: '0' }, { quantity: '-1' }, { quantity: '1e3' }, { quantity: '1000000000' }, { quantity: '0.0001' },
    { quantity: 12 }, { unit: 'LITRE' }, { allergens: [] }, { allergens: [' '] }, { storageHistory: '' },
    { pickupPoint: { lat: 91, lng: 77 } }, { pickupPoint: { lat: 12, lng: 181 } }, { photoId: 'invalid' },
    { preparedAt: '2026-01-01T10:00:00' }]) assert.equal(createSchema.safeParse({ ...input, ...changed }).success, false);
  assert.equal(updateSchema.safeParse({ expectedVersion: 1 }).success, false);
  assert.equal(updateSchema.safeParse({ expectedVersion: 0, description: 'Changed' }).success, false);
  assert.equal(updateSchema.safeParse({ expectedVersion: 1, quantity: '1.5' }).success, true);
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
test('images reject MIME/signature mismatch, corrupt data and oversize and remove metadata', async () => {
  const jpeg = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ff0000' } }).jpeg().withExif({ IFD0: { Artist: 'Synthetic identifying metadata' } }).toBuffer();
  const clean = await inspectImage(jpeg, 'image/jpeg');
  assert.equal((await sharp(clean).metadata()).exif, undefined);
  const png = await sharp(jpeg).png().toBuffer();
  assert.ok((await inspectImage(png, 'image/png')).length);
  await assert.rejects(inspectImage(jpeg, 'image/png'), { status: 415 });
  await assert.rejects(inspectImage(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg'), { status: 415 });
  await assert.rejects(inspectImage(Buffer.from('<svg/>'), 'image/svg+xml'), { status: 415 });
  await assert.rejects(inspectImage(Buffer.alloc(MAX_IMAGE_BYTES + 1), 'image/png'), { status: 413 });
});
