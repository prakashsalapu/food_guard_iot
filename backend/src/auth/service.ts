import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { db, createProfile, readProfile, profilePoint, lockSessionFamily, type Tx } from './repository.js';
import { csrfFor, digest, newRefresh, refreshLifetimeMs, signAccess } from './security.js';
import type { z } from 'zod';
import type { signupCompletionSchema, profileSchema } from './schemas.js';
import { consumeVerification } from './signup-verification.js';
import { operationalEligibility } from './eligibility.js';
import { notifyAvailableFood, notifyAvailableTasks } from '../notifications/matching.js';

export class AuthError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const invalid = () => new AuthError(401, 'UNAUTHENTICATED', 'Invalid credentials or session.');
export const publicUser = (user: { id: string; role: string; approval: string; verified_at: Date | null; policy_accepted_at?: Date | null }) =>
  ({ policyAccepted: user.role === 'ADMIN' || !!user.policy_accepted_at, id: user.id, role: user.role, approval: user.approval, verified: user.verified_at !== null,
    operational: operationalEligibility({ role: user.role, approval: user.approval, verified: user.verified_at !== null }) });
export type SessionContext = { userAgent?: string; previousToken?: string };
export async function register(input: z.output<typeof signupCompletionSchema>, proof: string, context: SessionContext = {}) {
  try {
    return await db().$transaction(async (tx) => {
      const verified = await consumeVerification(tx, proof);
      if (verified.email !== input.email) throw new AuthError(403, 'VERIFICATION_REQUIRED', 'This signup no longer matches the verified email. Start again.');
      const user = await tx.user.create({ data: { email: verified.email, password_hash: verified.passwordHash, verified_at: verified.verifiedAt, role: input.role, approval: 'APPROVED', policy_accepted_at: new Date(), privacy_version: '2026-12-16', terms_version: '2026-12-16' } });
      await createProfile(tx, user.id, input.displayName, input.adultContact, input.servicePoint, input.address);
      return issueSession(user, tx, context);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AuthError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    throw error;
  }
}
export async function issueSession(user: { id: string; role: string; approval: string; verified_at: Date | null; policy_accepted_at?: Date | null }, tx: Tx = db(), context: SessionContext = {}) {
  if (user.approval === 'SUSPENDED') throw invalid();
  const token = newRefresh();
  const refreshDigest = digest(token);
  // Successful sign-in replaces the cookie in this browser. Retire only that
  // account's previous family; independent devices remain signed in.
  if (context.previousToken && /^[A-Za-z0-9_-]{43}$/.test(context.previousToken)) {
    const previous = await tx.session.findUnique({ where: { refresh_digest: digest(context.previousToken) } });
    if (previous?.user_id === user.id) {
      await lockSessionFamily(tx, previous.family_id);
      await tx.session.updateMany({ where: { family_id: previous.family_id, user_id: user.id, revoked_at: null }, data: { revoked_at: new Date() } });
    }
  }
  const session = await tx.session.create({ data: { user_id: user.id, family_id: randomUUID(), refresh_digest: refreshDigest,
    user_agent: context.userAgent?.slice(0, 512) ?? null, last_seen_at: new Date(),
    expires_at: new Date(Date.now() + refreshLifetimeMs) } });
  return { token, data: { accessToken: signAccess(user.id, session.id), csrfToken: csrfFor(session.id, refreshDigest), user: publicUser(user) } };
}
export async function login(email: string, password: string, context: SessionContext = {}) {
  const user = await db().user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  if (!user?.password_hash) { await bcrypt.compare(password, '$2b$12$hLgW1f5afhD0LKwLRBWf2uzmClKDmwdeLtDUvLKiBNU/i1YPzHjkG'); throw invalid(); }
  if (!await bcrypt.compare(password, user.password_hash)) throw invalid();
  return db().$transaction(tx => issueSession(user, tx, context));
}
export async function refresh(token: string) {
  const refreshDigest = digest(token);
  const old = await db().session.findUnique({ where: { refresh_digest: refreshDigest }, include: { user: true } });
  if (!old) throw invalid();
  if (old.consumed_at || old.revoked_at) {
    await db().session.updateMany({ where: { family_id: old.family_id }, data: { revoked_at: new Date() } });
    throw invalid();
  }
  if (old.expires_at <= new Date() || old.user.approval === 'SUSPENDED') throw invalid();
  const nextToken = newRefresh();
  const nextDigest = digest(nextToken);
  const newId = randomUUID();
  const rotated = await db().$transaction(async (tx) => {
    await lockSessionFamily(tx, old.family_id);
    const changed = await tx.session.updateMany({ where: { id: old.id, consumed_at: null, revoked_at: null, expires_at: { gt: new Date() } }, data: { consumed_at: new Date() } });
    if (changed.count !== 1) return false;
    await tx.session.create({ data: { id: newId, user_id: old.user_id, family_id: old.family_id, refresh_digest: nextDigest,
      user_agent: old.user_agent, created_at: old.created_at, last_seen_at: new Date(),
      expires_at: new Date(Date.now() + refreshLifetimeMs) } });
    return true;
  });
  if (!rotated) {
    await db().session.updateMany({ where: { family_id: old.family_id }, data: { revoked_at: new Date() } });
    throw invalid();
  }
  return { token: nextToken, data: { accessToken: signAccess(old.user_id, newId), csrfToken: csrfFor(newId, nextDigest), user: publicUser(old.user) } };
}
export async function logout(token: string) {
  await db().$transaction(async tx => {
    const session = await tx.session.findUnique({ where: { refresh_digest: digest(token) } });
    if (!session) return;
    await lockSessionFamily(tx, session.family_id);
    await tx.session.updateMany({ where: { family_id: session.family_id, revoked_at: null }, data: { revoked_at: new Date() } });
  });
}
export async function changePassword(userId: string, current: string, next: string) {
  const user = await db().user.findUnique({ where: { id: userId } });
  if (!user) throw invalid();
  if (!user.password_hash) throw new AuthError(409, 'PASSWORD_UNAVAILABLE', 'Your account uses Google sign-in and has no FoodGuard password to change.');
  if (!await bcrypt.compare(current, user.password_hash)) throw invalid();
  const nextHash = await bcrypt.hash(next, 12);
  await db().$transaction(async (tx) => {
    const result = await tx.user.updateMany({ where: { id: userId, password_hash: user.password_hash }, data: { password_hash: nextHash } });
    if (result.count !== 1) throw new AuthError(409, 'STATE_CONFLICT', 'Password changed concurrently.');
    await tx.session.updateMany({ where: { user_id: userId, revoked_at: null }, data: { revoked_at: new Date() } });
  });
}
export async function getProfile(userId: string) {
  const profile = await readProfile(userId);
  if (!profile) throw new AuthError(404, 'NOT_FOUND', 'Profile not found.');
  const capacities = await db().capacity.findMany({ where: { orphanage_id: userId }, select: { unit: true, maximum: true, reserved: true } });
  return { displayName: profile.display_name, adultContact: profile.adult_contact, imageUrl: profile.image_url, address: profile.address,
    servicePoint: { lat: profile.lat, lng: profile.lng }, available: profile.available,
    capacities: capacities.map((c) => ({ unit: c.unit, maximum: c.maximum.toString(), reserved: c.reserved.toString() })) };
}
export async function updateProfile(userId: string, role: string, patch: z.output<typeof profileSchema>) {
  if (patch.available !== undefined && role !== 'VOLUNTEER') throw new AuthError(403, 'FORBIDDEN', 'Field is not available for this role.');
  if (patch.capacities && role !== 'ORPHANAGE') throw new AuthError(403, 'FORBIDDEN', 'Field is not available for this role.');
  if (patch.capacities && new Set(patch.capacities.map((c) => c.unit)).size !== patch.capacities.length) throw new AuthError(400, 'VALIDATION_ERROR', 'Duplicate capacity unit.');
  await db().$transaction(async (tx) => {
    await tx.profile.update({ where: { user_id: userId }, data: {
      ...(patch.displayName !== undefined ? { display_name: patch.displayName } : {}),
      ...(patch.adultContact !== undefined ? { adult_contact: patch.adultContact } : {}),
      ...(patch.address !== undefined ? { address: patch.address } : {}),
      ...(patch.available !== undefined ? { available: patch.available } : {}),
    } });
    if (patch.servicePoint) await profilePoint(tx, userId, patch.servicePoint);
    for (const capacity of patch.capacities ?? []) {
      const rows = await tx.$queryRaw<Array<{ reserved: Prisma.Decimal }>>`SELECT reserved FROM capacities WHERE orphanage_id=${userId}::uuid AND unit=${capacity.unit}::"Unit" FOR UPDATE`;
      if (rows[0] && new Prisma.Decimal(capacity.maximum).lessThan(rows[0].reserved)) throw new AuthError(409, 'CAPACITY_CONFLICT', 'Maximum is below reserved capacity.');
      await tx.capacity.upsert({ where: { orphanage_id_unit: { orphanage_id: userId, unit: capacity.unit } },
        create: { orphanage_id: userId, unit: capacity.unit, maximum: capacity.maximum, reserved: '0' },
        update: { maximum: capacity.maximum } });
    }
    if (role === 'ORPHANAGE' && (patch.capacities || patch.servicePoint)) await notifyAvailableFood(tx, userId);
    if (role === 'VOLUNTEER' && (patch.available || patch.servicePoint)) await notifyAvailableTasks(tx, userId);
  });
  return getProfile(userId);
}
