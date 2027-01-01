import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoPart } from '../src/lib/photo-part.ts';

test('photo multipart part exposes bytes and the selected MIME type to Expo fetch', async () => {
  const content = new Uint8Array([1, 2, 3]);
  let opened = '';
  const part = photoPart('file:///cache/picked.png', 'food.png', 'image/png', uri => {
    opened = uri;
    return { size: content.length, bytes: async () => content };
  }) as unknown as { name: string; type: string; bytes: () => Promise<Uint8Array>; uri?: string };
  assert.equal(opened, 'file:///cache/picked.png');
  assert.equal(part.name, 'food.png');
  assert.equal(part.type, 'image/png');
  assert.equal(part.uri, undefined);
  assert.deepEqual(await part.bytes(), content);
});

test('photo multipart rejects oversized files before reading them', async () => {
  let read = false;
  const part = photoPart('file:///cache/large.png', 'large.png', 'image/png', () => ({ size: 5 * 1024 * 1024 + 1, bytes: async () => { read = true; return new Uint8Array(); } })) as unknown as { bytes: () => Promise<Uint8Array> };
  await assert.rejects(part.bytes(), /5 MiB/);
  assert.equal(read, false);
});
