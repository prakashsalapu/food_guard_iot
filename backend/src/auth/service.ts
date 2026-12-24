import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { db, createProfile, readProfile, profilePoint, lockSessionFamily, lockedUser, type Tx } from './repository.js';
import { csrfFor, digest, newRefresh, refreshLifetimeMs, signAccess } from './security.js';
import type { z } from 'zod';
import type { signupCompletionSchema, profileSchema } from './schemas.js';
import { consumeVerification } from './signup-verification.js';
import { operationalEligibility } from './eligibility.js';
import { notifyAvailableFood, notifyAvailableTasks } from '../notifications/matching.js';
import { passwordFormatError, passwordIsCompromised, validatePassword } from './password-policy.js';
import { isDisposableEmail } from './email-policy.js';

export class AuthError extends Error {
  constructor(public status: number, public code: string, message: string, public field?: string) { super(message); }
}
const invalid = () => new AuthError(401, 'UNAUTHENTICATED', 'Invalid credentials or session.');
export const replaced = () => new AuthError(401, 'SESSION_REPLACED', 'Your account was signed in on another device. For your security, this session has been ended.');
export const publicUser = (user: { id: string; role: string; approval: string; verified_at: Date | null; policy_accepted_at?: Date | null }) =>
  ({ verificationRequired: !env.TEMPORARY_RELAX_EMAIL_POLICY, policyAccepted: user.role === 'ADMIN' || !!user.policy_accepted_at, id: user.id, role: user.role, approval: user.approval, verified: user.verified_at !== null,
    operational: operationalEligibility({ role: user.role, approval: user.approval, verified: user.verified_at !== null }) });
export type SessionContext = { userAgent?: string; previousToken?: string };
export async function register(input: z.output<typeof signupCompletionSchema>, proof: string, context: SessionContext = {}) {
  try {
    return await db().$transaction(async (tx) => {
      const verified = await consumeVerification(tx, proof);
      if (verified.email !== input.email) throw new AuthError(403, 'VERIFICATION_REQUIRED', 'This signup no longer matches the verified email. Start again.');
      const user = await tx.user.create({ data: { email: verified.email, password_hash: verified.passwordHash, password_policy_version: 1, verified_at: verified.verifiedAt, role: input.role, approval: 'APPROVED', policy_accepted_at: new Date(), privacy_version: '2026-12-16', terms_version: '2026-12-16' } });
      await createProfile(tx, user.id, user.role, input.displayName, input.adultContact, input.servicePoint, input.address);
      return issueSession(user, tx, context);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AuthError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    throw error;
  }
}
export async function issueSession(user: { id: string; role: string; approval: string; verified_at: Date | null; policy_accepted_at?: Date | null }, tx: Tx, context: SessionContext = {}) {
  if (user.approval === 'SUSPENDED') throw invalid();
  const token = newRefresh();
  const refreshDigest = digest(token);
  const current = await lockedUser(tx, user.id);
  if (!current || current.approval === 'SUSPENDED') throw invalid();
  if (isDisposableEmail(current.email)) throw new AuthError(403, 'EMAIL_DISPOSABLE', 'This email address cannot be used to access FoodGuard.');
  if (current.password_hash && current.password_policy_version < 1) throw new AuthError(403, 'PASSWORD_RESET_REQUIRED', 'Please reset your password before signing in.');
  const familyId = randomUUID();
  const issuedAt = new Date();
  const session = await tx.session.create({ data: { user_id: user.id, family_id: familyId, refresh_digest: refreshDigest,
    user_agent: context.userAgent?.slice(0, 512) ?? null, last_seen_at: new Date(),
    expires_at: new Date(Date.now() + refreshLifetimeMs) } });
  return { token, audit: { userId: user.id, familyId, issuedAt }, data: { accessToken: signAccess(user.id, session.id), csrfToken: csrfFor(session.id, refreshDigest), user: publicUser(current) } };
}
export async function login(email: string, password: string, context: SessionContext = {}) {
  const user = await db().user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  if (!user?.password_hash) { await bcrypt.compare(password, '$2b$12$hLgW1f5afhD0LKwLRBWf2uzmClKDmwdeLtDUvLKiBNU/i1YPzHjkG'); throw invalid(); }
  if (!await bcrypt.compare(password, user.password_hash)) throw invalid();
  if (passwordFormatError(password) || await passwordIsCompromised(password)) throw new AuthError(403, 'PASSWORD_RESET_REQUIRED', user.role === 'ADMIN' ? 'Your password must be reset through administrator provisioning.' : 'Please reset your password before signing in.');
  return db().$transaction(async tx => {
    const current = await lockedUser(tx, user.id);
    if (!current || current.password_hash !== user.password_hash) throw invalid();
    const verified = current.password_policy_version === 1 ? current : await tx.user.update({ where: { id: current.id }, data: { password_policy_version: 1 } });
    return issueSession(verified, tx, context);
  });
}
export async function refresh(token: string) {
  const refreshDigest = digest(token);
  const old = await db().session.findUnique({ where: { refresh_digest: refreshDigest }, include: { user: true } });
  if (!old) throw invalid();
  if (isDisposableEmail(old.user.email)) throw invalid();
  if (old.revoked_reason === 'REPLACED') throw replaced();
  if (old.consumed_at || old.revoked_at) {
    await db().session.updateMany({ where: { family_id: old.family_id, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'SECURITY_REVOCATION' } });
    throw invalid();
  }
  if (old.expires_at <= new Date() || old.user.approval === 'SUSPENDED') throw invalid();
  const nextToken = newRefresh();
  const nextDigest = digest(nextToken);
  const newId = randomUUID();
  const rotated = await db().$transaction(async (tx) => {
    const currentUser = await lockedUser(tx, old.user_id);
    if (!currentUser || currentUser.approval === 'SUSPENDED') throw invalid();
    await lockSessionFamily(tx, old.family_id);
    const current = await tx.session.findUnique({ where: { id: old.id } });
    if (current?.revoked_reason === 'REPLACED') throw replaced();
    const changed = await tx.session.updateMany({ where: { id: old.id, consumed_at: null, revoked_at: null, expires_at: { gt: new Date() } }, data: { consumed_at: new Date() } });
    if (changed.count !== 1) return false;
    await tx.session.create({ data: { id: newId, user_id: old.user_id, family_id: old.family_id, refresh_digest: nextDigest,
      user_agent: old.user_agent, created_at: old.created_at, last_seen_at: new Date(),
      expires_at: new Date(Date.now() + refreshLifetimeMs) } });
    return true;
  });
  if (!rotated) {
    await db().session.updateMany({ where: { family_id: old.family_id, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'SECURITY_REVOCATION' } });
    throw invalid();
  }
  return { token: nextToken, data: { accessToken: signAccess(old.user_id, newId), csrfToken: csrfFor(newId, nextDigest), user: publicUser(old.user) } };
}
export async function logout(token: string) {
  await db().$transaction(async tx => {
    const session = await tx.session.findUnique({ where: { refresh_digest: digest(token) } });
    if (!session) return;
    await lockSessionFamily(tx, session.family_id);
    await tx.session.updateMany({ where: { family_id: session.family_id, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'MANUAL_LOGOUT' } });
  });
}
export async function changePassword(userId: string, current: string, next: string) {
  const user = await db().user.findUnique({ where: { id: userId } });
  if (!user) throw invalid();
  if (!user.password_hash) throw new AuthError(409, 'PASSWORD_UNAVAILABLE', 'Your account uses Google sign-in and has no FoodGuard password to change.');
  if (!await bcrypt.compare(current, user.password_hash)) throw invalid();
  await validatePassword(next, 'newPassword');
  const nextHash = await bcrypt.hash(next, 12);
  await db().$transaction(async (tx) => {
    const result = await tx.user.updateMany({ where: { id: userId, password_hash: user.password_hash }, data: { password_hash: nextHash, password_policy_version: 1 } });
    if (result.count !== 1) throw new AuthError(409, 'STATE_CONFLICT', 'Password changed concurrently.');
    await tx.session.updateMany({ where: { user_id: userId, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'PASSWORD_CHANGE' } });
  });
}
export async function getProfile(userId: string) {
  const profile = await readProfile(userId);
  if (!profile) throw new AuthError(404, 'NOT_FOUND', 'Profile not found.');
  return { displayName: profile.display_name, adultContact: profile.adult_contact, imageUrl: profile.image_url, address: profile.address,
    servicePoint: { lat: profile.lat, lng: profile.lng }, available: profile.available };
}
export async function updateProfile(userId: string, role: string, patch: z.output<typeof profileSchema>) {
  if (patch.available !== undefined && role !== 'VOLUNTEER') throw new AuthError(403, 'FORBIDDEN', 'Field is not available for this role.');
  await db().$transaction(async (tx) => {
    await tx.profile.update({ where: { user_id: userId }, data: {
      ...(patch.displayName !== undefined ? { display_name: patch.displayName } : {}),
      ...(patch.adultContact !== undefined ? { adult_contact: patch.adultContact } : {}),
      ...(patch.address !== undefined ? { address: patch.address } : {}),
      ...(patch.available !== undefined ? { available: patch.available } : {}),
    } });
    if (patch.servicePoint) await profilePoint(tx, userId, patch.servicePoint);
    if (role === 'ORPHANAGE' && patch.servicePoint) await notifyAvailableFood(tx, userId);
    if (role === 'VOLUNTEER' && (patch.available || patch.servicePoint)) await notifyAvailableTasks(tx, userId);
  });
  return getProfile(userId);
}
