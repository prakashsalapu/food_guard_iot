import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { cloudinaryProvider, downloadImage, imageVersion, MAX_IMAGE_BYTES, type ImageWidth } from '../donations/photos.js';
import { db } from './repository.js';
import { AuthError } from './service.js';
import { env } from '../config/env.js';
import { localTestImages } from '../donations/local-test-images.js';
import { mobileMailpitEnabled } from './signup-verification.js';

// Use the existing filesystem provider only in the guarded isolated mobile stack.
const profileImageProvider = mobileMailpitEnabled() ? localTestImages() : cloudinaryProvider;

export async function prepareProfileImage(buffer: Buffer, mime: string) {
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new AuthError(413, 'PAYLOAD_TOO_LARGE', 'Image must be at most 5 MiB.');
  const formats: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
  if (!formats[mime]) throw new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Choose a JPEG, PNG, GIF or WebP image.');
  if (mime === 'image/gif' && !['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii')))
    throw new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Image could not be decoded.');
  try {
    const image = sharp(buffer, { limitInputPixels: 25_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== formats[mime] || (metadata.pages ?? 1) !== 1) throw new Error('Invalid format');
    return await image.rotate().resize(512, 512, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer();
  } catch { throw new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Image could not be decoded.'); }
}
export const cleanupDelayMs = (attempts: number) => Math.min(24 * 60 * 60_000, 60_000 * 2 ** Math.min(attempts, 11));

export async function retryProfileImageCleanup() {
  const jobs = await db().profileImageCleanup.findMany({ where: { next_attempt_at: { lte: new Date() } }, orderBy: { next_attempt_at: 'asc' }, take: 20 });
  for (const job of jobs) {
    await db().$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ asset_key: string }>>`SELECT asset_key FROM profile_image_cleanup WHERE asset_key=${job.asset_key} AND next_attempt_at <= now() FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return;
      await tx.$queryRaw`SELECT user_id FROM profiles WHERE user_id=${job.owner_id}::uuid FOR UPDATE`;
      const active = await tx.profile.findFirst({ where: { image_public_id: job.asset_key }, select: { user_id: true } });
      if (active) { await tx.profileImageCleanup.delete({ where: { asset_key: job.asset_key } }); return; }
      try {
        await profileImageProvider.destroy(job.asset_key);
        await tx.profileImageCleanup.delete({ where: { asset_key: job.asset_key } });
      } catch {
        await tx.profileImageCleanup.update({ where: { asset_key: job.asset_key }, data: { attempts: { increment: 1 }, next_attempt_at: new Date(Date.now() + cleanupDelayMs(job.attempts)) } });
      }
    }, { timeout: 20000 });
  }
}
export function startProfileImageCleanup(onError: () => void) {
  let pending: Promise<void> | undefined;
  const run = () => { if (!pending) pending = retryProfileImageCleanup().catch(onError).finally(() => { pending = undefined; }); };
  const timer = setInterval(run, 60_000); timer.unref();
  return async () => { clearInterval(timer); await pending; };
}
export async function replaceProfileImage(userId: string, buffer: Buffer, mime: string) {
  const clean = await prepareProfileImage(buffer, mime);
  const key = `${env.CLOUDINARY_ASSET_FOLDER ?? 'foodguard/profiles'}/${randomUUID()}`;
  // Persist the cleanup intent before the external upload, including ambiguous timeouts.
  await db().profileImageCleanup.create({ data: { asset_key: key, owner_id: userId, next_attempt_at: new Date(Date.now() + 15 * 60_000) } });
  try { await profileImageProvider.upload(key, clean); }
  catch { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Image upload failed.'); }
  await db().$transaction(async tx => {
    await tx.$queryRaw`SELECT user_id FROM profiles WHERE user_id=${userId}::uuid FOR UPDATE`;
    const profile = await tx.profile.findUnique({ where: { user_id: userId }, select: { image_public_id: true } });
    if (!profile) throw new AuthError(404, 'NOT_FOUND', 'Profile not found.');
    await tx.profile.update({ where: { user_id: userId }, data: { image_url: '/me/profile/image', image_public_id: key } });
    if (profile.image_public_id) await tx.profileImageCleanup.upsert({ where: { asset_key: profile.image_public_id }, create: { asset_key: profile.image_public_id, owner_id: userId }, update: {} });
    await tx.profileImageCleanup.delete({ where: { asset_key: key } });
  });
}
export async function removeProfileImage(userId: string) {
  await db().$transaction(async tx => {
    await tx.$queryRaw`SELECT user_id FROM profiles WHERE user_id=${userId}::uuid FOR UPDATE`;
    const profile = await tx.profile.findUnique({ where: { user_id: userId }, select: { image_public_id: true } });
    if (!profile) throw new AuthError(404, 'NOT_FOUND', 'Profile not found.');
    await tx.profile.update({ where: { user_id: userId }, data: { image_url: null, image_public_id: null } });
    if (profile.image_public_id) await tx.profileImageCleanup.upsert({ where: { asset_key: profile.image_public_id }, create: { asset_key: profile.image_public_id, owner_id: userId }, update: {} });
  });
}
export async function readProfileImageConditional(userId: string, width?: ImageWidth, previousVersion?: string) {
  const profile = await db().profile.findUnique({ where: { user_id: userId }, select: { image_public_id: true } });
  if (!profile?.image_public_id) throw new AuthError(404, 'NOT_FOUND', 'Profile image not found.');
  const version = imageVersion(profile.image_public_id, width);
  if (previousVersion === version) return { buffer: Buffer.alloc(0), version, notModified: true };
  try { return { buffer: (await downloadImage(profileImageProvider, profile.image_public_id, 'image/jpeg', width)).buffer, version, notModified: false }; }
  catch { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Image unavailable.'); }
}
export async function readProfileImage(userId: string, width?: ImageWidth) {
  return (await readProfileImageConditional(userId, width)).buffer;
}
