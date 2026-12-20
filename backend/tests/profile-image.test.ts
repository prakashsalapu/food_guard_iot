import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cleanupDelayMs, prepareProfileImage } from '../src/auth/profile-image.js';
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
