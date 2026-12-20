import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cleanupDelayMs, prepareProfileImage, readProfileImage, readProfileImageConditional } from '../src/auth/profile-image.js';
import { cloudinaryProvider } from '../src/donations/photos.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
test('profile pictures validate format and resize to 512 square', async () => {
  for (const [format, mime] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'], ['gif', 'image/gif']] as const) {
    const input = await sharp({ create: { width: 40, height: 80, channels: 3, background: '#13934a' } }).toFormat(format).toBuffer();
    const output = await prepareProfileImage(input, mime);
    const metadata = await sharp(output).metadata();
    assert.equal(metadata.width, 512); assert.equal(metadata.height, 512); assert.equal(metadata.format, 'jpeg');
    await assert.rejects(() => prepareProfileImage(input, mime === 'image/gif' ? 'image/png' : 'image/gif'));
  }
  await assert.rejects(() => prepareProfileImage(Buffer.from('not an image'), 'image/jpeg'));
  await assert.rejects(() => prepareProfileImage(Buffer.from('GIF89a'), 'image/gif'));
  await assert.rejects(() => prepareProfileImage(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/png'));
});

test('cleanup retry delay grows and is capped', () => {
  assert.equal(cleanupDelayMs(0), 60000);
  assert.equal(cleanupDelayMs(1), 120000);
  assert.equal(cleanupDelayMs(20), 86400000);
});

test('profile reads support bounded derivatives and preserve original reads', async () => {
  const db = getPrisma();
  const find = db.profile.findUnique; const download = cloudinaryProvider.download; const variant = cloudinaryProvider.downloadVariant;
  let exists = true; let calls = 0; let key = 'private-profile';
  db.profile.findUnique = (async ({ where }: { where: { user_id: string } }) => {
    assert.equal(where.user_id, 'owner');
    return exists ? { image_public_id: key } : null;
  }) as unknown as typeof find;
  cloudinaryProvider.download = async () => Buffer.from('original');
  cloudinaryProvider.downloadVariant = async (_key, mime, width) => { calls++; assert.equal(mime, 'image/jpeg'); assert.equal(width, 160); return { buffer: Buffer.from('thumbnail'), mime }; };
  try {
    assert.equal((await readProfileImage('owner')).toString(), 'original');
    assert.equal((await readProfileImage('owner', 160)).toString(), 'thumbnail');
    const first = await readProfileImageConditional('owner', 160);
    assert.equal((await readProfileImageConditional('owner', 160, first.version)).notModified, true);
    key = 'replacement-profile';
    assert.equal((await readProfileImageConditional('owner', 160, first.version)).notModified, false);
    exists = false;
    await assert.rejects(readProfileImage('owner', 160), { status: 404 });
    assert.equal(calls, 3);
  } finally {
    db.profile.findUnique = find; cloudinaryProvider.download = download; cloudinaryProvider.downloadVariant = variant; await disconnectDatabase();
  }
});
