import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { v2 as cloudinary } from 'cloudinary';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { nearbyWhere } from '../deliveries/repository.js';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';
import type { Principal } from '../auth/middleware.js';
import { eligibleDonor, assertOwner } from './service.js';
import { detail as orphanageDonationDetail } from '../allocation/service.js';
import { db, transaction } from './repository.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export async function inspectImage(buffer: Buffer, mime: string) {
  if (buffer.length > MAX_IMAGE_BYTES) throw new AuthError(413, 'PAYLOAD_TOO_LARGE', 'Image must not exceed 5 MiB.');
  const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const png = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = buffer.subarray(0, 4).equals(Buffer.from('RIFF')) && buffer.subarray(8, 12).equals(Buffer.from('WEBP'));
  const format = jpeg ? 'jpeg' : png ? 'png' : webp ? 'webp' : undefined;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime) || !format)
    throw new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected a JPEG, PNG or WebP image.');
  try {
    const image = sharp(buffer, { limitInputPixels: 25_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if ((metadata.pages ?? 1) !== 1 || metadata.format !== format) throw new Error('Invalid image');
    // Re-encode to decode the complete input and strip EXIF/GPS and other metadata.
    const output = await image.rotate().toFormat(format === 'jpeg' ? 'jpeg' : 'png').toBuffer();
    if (output.length > MAX_IMAGE_BYTES) throw new AuthError(413, 'PAYLOAD_TOO_LARGE', 'Processed image exceeds 5 MiB.');
    return output;
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Image could not be decoded.');
  }
}
export interface ImageProvider {
  upload(key: string, buffer: Buffer): Promise<void>;
  destroy(key: string): Promise<void>;
  download(key: string, mime: string): Promise<Buffer>;
  downloadVariant?(key: string, mime: string, width: ImageWidth): Promise<{ buffer: Buffer; mime: string }>;
}
export const imageWidths = [160, 256, 640, 960] as const;
export type ImageWidth = typeof imageWidths[number];
export function imageWidth(value: unknown): ImageWidth | undefined {
  return typeof value === 'string' && imageWidths.some(width => String(width) === value) ? Number(value) as ImageWidth : undefined;
}
export function imageVersion(key: string, width?: ImageWidth) {
  return `W/"${createHash('sha256').update(JSON.stringify([key, width ?? 'original'])).digest('base64url')}"`;
}
function configured() {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET)
    throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Image provider is not configured.');
  cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
}
export const cloudinaryProvider: ImageProvider = {
  async upload(key, buffer) {
    configured();
    await new Promise<void>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({ public_id: key, type: 'authenticated', resource_type: 'image',
        overwrite: false, timeout: 10000, allowed_formats: ['jpg', 'png'], unique_filename: false },
      (error, result) => error || !result || result.public_id !== key || result.type !== 'authenticated' ||
        result.resource_type !== 'image' || !['jpg', 'png'].includes(result.format) || result.bytes > MAX_IMAGE_BYTES ?
        reject(new Error('Upload failed')) : resolve());
      stream.on('error', reject);
      stream.end(buffer);
    });
  },
  async destroy(key) {
    configured();
    const options = { resource_type: 'image' as const, type: 'authenticated' as const, invalidate: true, timeout: 10000 };
    const result: { result: string } = await cloudinary.uploader.destroy(key, options);
    if (!['ok', 'not found'].includes(result.result)) throw new Error('Cleanup failed');
  },
  async download(key, mime) {
    configured();
    const url = cloudinary.utils.private_download_url(key, mime === 'image/png' ? 'png' : 'jpg', {
      type: 'authenticated', resource_type: 'image', expires_at: Math.floor(Date.now() / 1000) + 60, attachment: false,
    });
    const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!response.ok) throw new Error('Image unavailable');
    if (!response.body) throw new Error('Image unavailable');
    const reader = response.body.getReader(); const chunks: Buffer[] = []; let bytes = 0;
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error('Invalid provider image'); }
        chunks.push(Buffer.from(part.value));
      }
    } finally { reader.releaseLock(); }
    if (!bytes) throw new Error('Invalid provider image');
    return Buffer.concat(chunks, bytes);
  },
  async downloadVariant(key, mime, width) {
    configured();
    // The signed URL stays server-side; the browser only receives the authorized bytes.
    const url = cloudinary.url(key, { type: 'authenticated', resource_type: 'image', secure: true, sign_url: true,
      crop: 'limit', width, quality: 'auto', fetch_format: 'auto' });
    const response = await fetch(url, { signal: AbortSignal.timeout(1200), redirect: 'error', headers: { Accept: mime } });
    if (!response.ok || !response.body) throw new Error('Image unavailable');
    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim();
    if (contentType !== mime) throw new Error('Invalid provider image');
    const reader = response.body.getReader(); const chunks: Buffer[] = []; let bytes = 0;
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error('Invalid provider image'); }
        chunks.push(Buffer.from(part.value));
      }
    } finally { reader.releaseLock(); }
    if (!bytes) throw new Error('Invalid provider image');
    return { buffer: Buffer.concat(chunks, bytes), mime: contentType };
  },
};
const derivativeFailures = new Map<string, number>();
export async function downloadImage(provider: ImageProvider, key: string, mime: string, width?: ImageWidth) {
  const failureKey = JSON.stringify([key, width]);
  const blocked = provider === cloudinaryProvider && (derivativeFailures.get(failureKey) ?? 0) > Date.now();
  if (width && provider.downloadVariant && !blocked) {
    try {
      const result = await provider.downloadVariant(key, mime, width);
      if (provider === cloudinaryProvider) derivativeFailures.delete(failureKey);
      return result;
    } catch {
      if (provider === cloudinaryProvider) {
        derivativeFailures.delete(failureKey);
        derivativeFailures.set(failureKey, Date.now() + 60000);
        if (derivativeFailures.size > 512) derivativeFailures.delete(derivativeFailures.keys().next().value!);
      }
    }
  }
  return { buffer: await provider.download(key, mime), mime };
}
const photoMetadata = z.strictObject({ id: z.uuid(), key: z.string().regex(/^foodguard\/(?:donations|development\/e2e)\/[0-9a-f-]{36}$/),
  mime: z.enum(['image/jpeg', 'image/png']), size: z.number().int().positive().max(MAX_IMAGE_BYTES) });

// Provider injection is for tests only. Production always uses the server-side Cloudinary adapter.
export function photoService(provider: ImageProvider = cloudinaryProvider) {
  return {
    async upload(principal: Principal, buffer: Buffer, mime: string, key?: string) {
      const clean = await inspectImage(buffer, mime);
      const id = randomUUID();
      const storedMime = clean[0] === 0xff ? 'image/jpeg' : 'image/png';
      const metadata = photoMetadata.parse({ id, key: `${env.CLOUDINARY_ASSET_FOLDER ?? 'foodguard/donations'}/${id}`, mime: storedMime, size: clean.length });
      const lookup = key ? { actor_id: principal.id, route: '/photos', key } : undefined;
      const digest = createHash('sha256').update(mime).update(clean).digest('hex');
      // Do not hold identity locks across external I/O: a suspension during an
      // upload must be observed by the persistence check, as on the original path.
      await transaction(tx => eligibleDonor(tx, principal));
      let attempted = false;
      try {
        return await transaction(async (tx) => {
          if (lookup) {
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(lookup)}, 0))::text`;
            const prior = await tx.idempotencyKey.findUnique({ where: { actor_id_route_key: lookup } });
            if (prior) {
              await eligibleDonor(tx, principal);
              if (prior.request_digest !== digest) throw new AuthError(409, 'IDEMPOTENCY_CONFLICT', 'This upload key was already used for another image.');
              return { id: prior.result_reference };
            }
          }
          if (provider === cloudinaryProvider) configured();
          attempted = true;
          await provider.upload(metadata.key, clean);
          await eligibleDonor(tx, principal);
          await tx.photo.create({ data: { id, donor_id: principal.id, private_asset_key: metadata.key, verified_type: metadata.mime, size_bytes: metadata.size } });
          if (lookup) await tx.idempotencyKey.create({ data: { ...lookup, request_digest: digest,
            result_reference: id, result_body: { id }, result_status: 201, expires_at: new Date(Date.now() + 30 * 86400000) } });
          return { id };
        });
      } catch (error) {
        // Never delete an asset after an ambiguous commit without checking for
        // its persisted record. Uncertain cleanup remains with maintenance.
        if (attempted) try {
          const persisted = await db().photo.findUnique({ where: { id } });
          if (!persisted) await provider.destroy(metadata.key);
        } catch { console.error(JSON.stringify({ code: 'PHOTO_CLEANUP_REQUIRED', assetKey: metadata.key })); }
        if (error instanceof AuthError) throw error;
        throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Image upload failed.');
      }
    },
    async remove(principal: Principal, id: string) {
      return transaction(async (tx) => {
        await eligibleDonor(tx, principal);
        await tx.$queryRaw`SELECT id FROM photos WHERE id=${id}::uuid FOR UPDATE`;
        const photo = await tx.photo.findUnique({ where: { id }, include: { _count: { select: { donations: true } } } });
        if (!photo) throw new AuthError(404, 'NOT_FOUND', 'Photo not found.');
        assertOwner(photo.donor_id, principal);
        if (photo._count.donations) throw new AuthError(409, 'STATE_CONFLICT', 'Linked photos are retained with donation history.');
        try { await provider.destroy(photo.private_asset_key); }
        catch { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Image cleanup failed; retry later.'); }
        await tx.photo.delete({ where: { id } });
      });
    },
    async read(principal: Principal, id: string, width?: ImageWidth, previousVersion?: string) {
      const photo = await transaction(async (tx) => {
        if (principal.role === 'DONOR') await eligibleDonor(tx, principal);
        const found = await tx.photo.findUnique({ where: { id }, include: { donations: { select: { id: true } } } });
        if (!found) throw new AuthError(404, 'NOT_FOUND', 'Photo not found.');
        if (principal.role === 'DONOR') assertOwner(found.donor_id, principal);
        if (!found.donations.length) throw new AuthError(403, 'FORBIDDEN', 'Photo must be linked to an accessible donation.');
        if (principal.role === 'VOLUNTEER') {
          // Match delivery discovery exactly; never grant blanket photo access.
          // Assigned volunteers retain access to their own delivery history.
          const accessible = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
            SELECT j.id FROM deliveries j
            JOIN donations d ON d.id=j.donation_id
            JOIN food_requests r ON r.id=j.request_id
            JOIN profiles p ON p.user_id=${principal.id}::uuid
            WHERE d.photo_id=${id}::uuid
              AND (j.volunteer_id=${principal.id}::uuid OR (${nearbyWhere(principal.id, env.MATCH_RADIUS_M)}) OR EXISTS
                (SELECT 1 FROM notifications n WHERE n.owner_id=${principal.id}::uuid AND n.kind='DELIVERY_AVAILABLE' AND n.resource_id=j.id))
            LIMIT 1`);
          if (!accessible.length) throw new AuthError(403, 'FORBIDDEN', 'Photo is not accessible to this volunteer.');
        }
        if (principal.role === 'ORPHANAGE') {
          let accessible = !!(await tx.notification.count({ where: { owner_id: principal.id, kind: 'DONATION_AVAILABLE', resource_id: { in: found.donations.map(d => d.id) } } }));
          for (const donation of found.donations) {
            try { await orphanageDonationDetail(principal, donation.id); accessible = true; break; }
            catch (error) { if (!(error instanceof AuthError) || ![403, 404].includes(error.status)) throw error; }
          }
          if (!accessible) throw new AuthError(403, 'FORBIDDEN', 'Photo is not accessible.');
        }
        return found;
      });
      const version = imageVersion(photo.private_asset_key, width);
      if (previousVersion === version) return { buffer: Buffer.alloc(0), mime: photo.verified_type, version, notModified: true };
      try { return { ...await downloadImage(provider, photo.private_asset_key, photo.verified_type, width), version, notModified: false }; }
      catch (error) {
        if (error instanceof AuthError) throw error;
        throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Image is unavailable.');
      }
    },
  };
}

// Explicit maintenance command only; row locks serialize cleanup with donation linking.
export async function cleanupUnclaimedPhotos(provider: ImageProvider = cloudinaryProvider) {
  const cutoff = new Date(Date.now() - 24 * 60 * 60_000);
  const candidates = await db().photo.findMany({ where: { created_at: { lt: cutoff }, donations: { none: {} } }, take: 100, orderBy: { created_at: 'asc' } });
  let removed = 0;
  for (const photo of candidates) {
    removed += await transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM photos WHERE id=${photo.id}::uuid FOR UPDATE`;
      const current = await tx.photo.findUnique({ where: { id: photo.id }, include: { _count: { select: { donations: true } } } });
      if (!current || current._count.donations || current.created_at >= cutoff) return 0;
      await provider.destroy(current.private_asset_key);
      await tx.photo.delete({ where: { id: current.id } });
      return 1;
    });
  }
  return removed;
}
