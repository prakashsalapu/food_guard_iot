import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloudinaryProvider, downloadImage, imageWidth, photoService, type ImageProvider } from '../src/donations/photos.js';
import { env } from '../src/config/env.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import type { Tx } from '../src/donations/repository.js';
import type { Principal } from '../src/auth/middleware.js';
import express from 'express';
import { readPhoto } from '../src/donations/controller.js';

test('volunteer photo reads require owned delivery or exact claim eligibility before media download', async () => {
  const db = getPrisma(), original = db.$transaction;
  let allowed = true, linked = true, downloads = 0, variants = 0, sql = '';
  const tx = {
    photo: { findUnique: async () => ({ donor_id: 'donor', private_asset_key: 'private-food-image', verified_type: 'image/png', donations: linked ? [{ id: 'donation' }] : [] }) },
    $queryRaw: async (query: { sql: string; values: unknown[] }) => { sql = query.sql; assert.ok(query.values.includes('volunteer')); assert.ok(query.values.includes('photo')); return allowed ? [{ id: 'delivery' }] : []; },
  } as unknown as Tx;
  db.$transaction = (async (work: (tx: Tx) => Promise<unknown>) => work(tx)) as typeof original;
  const provider: ImageProvider = { upload: async () => {}, destroy: async () => {}, download: async () => { downloads++; return Buffer.from('image'); }, downloadVariant: async () => { variants++; return { buffer: Buffer.from('thumbnail'), mime: 'image/png' }; } };
  const principal: Principal = { id: 'volunteer', role: 'VOLUNTEER', approval: 'APPROVED', verified: false };
  try {
    const result = await photoService(provider).read(principal, 'photo');
    assert.equal(result.mime, 'image/png'); assert.equal(downloads, 1);
    assert.equal((await photoService(provider).read(principal, 'photo', 640)).buffer.toString(), 'thumbnail');
    assert.equal(variants, 1);
    for (const guard of ['j.volunteer_id=', "j.status='AWAITING_CLAIM'", 'p.available', 'd.use_by>clock_timestamp()', 'ST_DWithin', 'NOT EXISTS']) assert.ok(sql.includes(guard), guard);
    allowed = false;
    await assert.rejects(photoService(provider).read(principal, 'photo', 640), { status: 403 });
    assert.equal(downloads, 1, 'unauthorized photos never reach the image provider');
    assert.equal(variants, 1, 'unauthorized photos never reach the derivative provider');
    linked = false;
    await assert.rejects(photoService(provider).read(principal, 'photo'), { status: 403 });
    assert.equal(downloads, 1);
  } finally { db.$transaction = original; await disconnectDatabase(); }
});

test('signed bounded variants stay server-side and preserve the original format', async () => {
  const old = { cloud: env.CLOUDINARY_CLOUD_NAME, key: env.CLOUDINARY_API_KEY, secret: env.CLOUDINARY_API_SECRET, fetch: globalThis.fetch };
  env.CLOUDINARY_CLOUD_NAME = 'fixture'; env.CLOUDINARY_API_KEY = 'fixture'; env.CLOUDINARY_API_SECRET = 'fixture-secret';
  try {
    globalThis.fetch = async (url, options) => {
      const path = new URL(String(url));
      assert.equal(path.hostname, 'res.cloudinary.com');
      assert.match(path.pathname, /\/image\/authenticated\/s--[^/]+--\//);
      assert.match(path.pathname, /c_limit/); assert.match(path.pathname, /w_640/);
      assert.match(path.pathname, /f_auto/); assert.match(path.pathname, /q_auto/);
      assert.equal((options?.headers as Record<string, string>).Accept, 'image/png');
      assert.equal(options?.redirect, 'error');
      return new Response(Buffer.from('fixture-image'), { status: 200, headers: { 'content-type': 'image/png' } });
    };
    const result = await cloudinaryProvider.downloadVariant!('foodguard/donations/fixture', 'image/png', 640);
    assert.equal(result.mime, 'image/png'); assert.equal(result.buffer.toString(), 'fixture-image');
    assert.equal(imageWidth('640'), 640); assert.equal(imageWidth('641'), undefined); assert.equal(imageWidth(['640']), undefined);
  } finally {
    env.CLOUDINARY_CLOUD_NAME = old.cloud; env.CLOUDINARY_API_KEY = old.key; env.CLOUDINARY_API_SECRET = old.secret; globalThis.fetch = old.fetch;
  }
});

test('an unavailable derivative falls back to the original image', async () => {
  const provider: ImageProvider = { upload: async () => {}, destroy: async () => {},
    download: async () => Buffer.from('original'), downloadVariant: async () => { throw new Error('unavailable'); } };
  const result = await downloadImage(provider, 'private', 'image/jpeg', 160);
  assert.equal(result.buffer.toString(), 'original'); assert.equal(result.mime, 'image/jpeg');
});

test('repeated failed derivatives enter a bounded cooldown', async () => {
  const download = cloudinaryProvider.download, variant = cloudinaryProvider.downloadVariant;
  let attempts = 0;
  cloudinaryProvider.download = async () => Buffer.from('original');
  cloudinaryProvider.downloadVariant = async () => { attempts++; throw new Error('unavailable'); };
  try {
    await downloadImage(cloudinaryProvider, 'cooldown-fixture', 'image/jpeg', 160);
    await downloadImage(cloudinaryProvider, 'cooldown-fixture', 'image/jpeg', 160);
    assert.equal(attempts, 1);
  } finally { cloudinaryProvider.download = download; cloudinaryProvider.downloadVariant = variant; }
});

test('HTTP revalidation checks access before returning cached image status', async (t) => {
  const db = getPrisma(), transaction = db.$transaction, original = cloudinaryProvider.downloadVariant;
  let allowed = true, downloads = 0;
  const tx = {
    photo: { findUnique: async () => ({ donor_id: 'donor', private_asset_key: 'private-fixture', verified_type: 'image/png', donations: [{ id: 'donation' }] }) },
    $queryRaw: async () => allowed ? [{ id: 'delivery' }] : [],
  } as unknown as Tx;
  db.$transaction = (async (work: (tx: Tx) => Promise<unknown>) => work(tx)) as typeof transaction;
  cloudinaryProvider.downloadVariant = async () => { downloads++; return { buffer: Buffer.alloc(32768, 1), mime: 'image/png' }; };
  const app = express();
  app.get('/photos/:id', (req, res, next) => { res.locals.principal = { id: 'volunteer', role: 'VOLUNTEER', approval: 'APPROVED', verified: true }; next(); }, readPhoto);
  app.use((error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(error.status ?? 500).end(); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  try {
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/photos/11111111-1111-4111-8111-111111111111?width=640`;
    const baselineAt = performance.now();
    const baselineFirst = await fetch(url); const baselineFirstBytes = (await baselineFirst.arrayBuffer()).byteLength;
    const baselineSecond = await fetch(url); const baselineSecondBytes = (await baselineSecond.arrayBuffer()).byteLength;
    const baselineMs = performance.now() - baselineAt;
    assert.equal(downloads, 2); assert.equal(baselineFirstBytes + baselineSecondBytes, 65536);
    downloads = 0;
    const firstAt = performance.now(); const first = await fetch(url); const firstBytes = (await first.arrayBuffer()).byteLength; const firstMs = performance.now() - firstAt;
    const version = first.headers.get('etag'); assert.ok(version);
    assert.equal(first.headers.get('cache-control'), 'private, no-store');
    const secondAt = performance.now(); const second = await fetch(url, { headers: { 'If-None-Match': version } }); const secondBytes = (await second.arrayBuffer()).byteLength; const secondMs = performance.now() - secondAt;
    assert.equal(first.status, 200); assert.equal(firstBytes, 32768);
    assert.equal(second.status, 304); assert.equal(secondBytes, 0); assert.equal(downloads, 1);
    allowed = false;
    const denied = await fetch(url, { headers: { 'If-None-Match': version } });
    assert.equal(denied.status, 403); assert.equal(downloads, 1);
    t.diagnostic(`Local HTTP fixture: baseline 2 requests, 65536 body bytes, 2 provider downloads, ${baselineMs.toFixed(1)} ms; revalidated 2 requests, ${firstBytes + secondBytes} body bytes, ${downloads} provider download, ${(firstMs + secondMs).toFixed(1)} ms.`);
  } finally {
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
    db.$transaction = transaction; cloudinaryProvider.downloadVariant = original; await disconnectDatabase();
  }
});
