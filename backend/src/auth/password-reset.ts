import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { db, lockedUser, type Tx } from './repository.js';
import { digest, newRefresh } from './security.js';
import { AuthError } from './service.js';
import { deliver, mobileMailpitEnabled, signupMailConfigured, testMailRecipientAllowed } from './signup-verification.js';
import { validatePassword } from './password-policy.js';

const lifetime = 10 * 60_000;
const cooldown = 60_000;
const hour = 60 * 60_000;
const invalid = () => new AuthError(400, 'CODE_INVALID', 'The code is invalid or expired. Request a new code and try again.');
const expired = () => new AuthError(403, 'RESET_EXPIRED', 'Password reset expired. Please start again.');
const keyFor = (email: string) => `password-reset:${email}`;
async function lock(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
function codeDigest(key: string, code: string) {
  if (!env.JWT_SECRET) throw new AuthError(503, 'EMAIL_UNAVAILABLE', 'Password recovery is temporarily unavailable. Please try again later.');
  return createHmac('sha256', env.JWT_SECRET).update(`${key}:${code}`).digest('hex');
}

export async function sendResetCode(email: string) {
  if (!signupMailConfigured() || (mobileMailpitEnabled() ? !testMailRecipientAllowed(email) : env.GMAIL_SENDER?.toLowerCase() !== 'foodguard.iot@gmail.com'))
    throw new AuthError(503, 'EMAIL_UNAVAILABLE', 'Password recovery is temporarily unavailable. Please try again later.');
  const cutoff = new Date(Date.now() - hour);
  await db().signupVerification.deleteMany({ where: { email: { startsWith: 'password-reset:' }, expires_at: { lt: cutoff }, sent_at: { lt: cutoff } } });
  const key = keyFor(email);
  const cookie = newRefresh();
  const browser = digest(cookie);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  const recipient = await db().$transaction(async tx => {
    await lock(tx, key);
    const previous = await tx.signupVerification.findUnique({ where: { email: key } });
    if (previous && +now - +previous.sent_at < cooldown) throw new AuthError(429, 'RESEND_COOLDOWN', 'Please wait one minute before requesting another code.');
    const sameWindow = previous && +now - +previous.window_start < hour;
    if (sameWindow && previous.send_count >= 5) throw new AuthError(429, 'RATE_LIMITED', 'Too many codes requested. Please try again later.');
    const user = await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, role: { in: ['DONOR', 'ORPHANAGE', 'VOLUNTEER'] } }, select: { id: true, email: true } });
    // password_hash is unused in this isolated key space and stores the bound user ID.
    const data = { browser_digest: browser, code_digest: codeDigest(key, code), expires_at: new Date(+now + lifetime), sent_at: now, window_start: sameWindow ? previous.window_start : now, send_count: sameWindow ? previous.send_count + 1 : 1, attempts: 0, verified_at: null, password_hash: user?.id ?? null };
    await tx.signupVerification.upsert({ where: { email: key }, create: { email: key, ...data }, update: data });
    return user?.email;
  });
  // Delivery is deliberately asynchronous so the response does not reveal account existence.
  // A failed delivery invalidates only this challenge; the user can request another code.
  if (recipient) void deliver(recipient, code, 'reset').catch(async () => {
    await db().signupVerification.updateMany({ where: { email: key, browser_digest: browser }, data: { code_digest: null } });
  }).catch(() => {});
  return cookie;
}

export async function verifyResetCode(cookie: string, code: string) {
  const browser = digest(cookie);
  const authorization = newRefresh();
  const result = await db().$transaction(async tx => {
    const row = await tx.signupVerification.findFirst({ where: { browser_digest: browser, email: { startsWith: 'password-reset:' } } });
    if (!row) return false;
    await lock(tx, row.email);
    const current = await tx.signupVerification.findUnique({ where: { email: row.email } });
    if (!current || current.browser_digest !== browser || !current.code_digest || current.expires_at <= new Date() || current.attempts >= 5) return false;
    const expected = Buffer.from(codeDigest(row.email, code), 'hex');
    const actual = Buffer.from(current.code_digest, 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      await tx.signupVerification.update({ where: { email: row.email }, data: { attempts: { increment: 1 } } });
      return false;
    }
    const user = current.password_hash && await tx.user.findFirst({ where: { id: current.password_hash, email: { equals: row.email.slice('password-reset:'.length), mode: 'insensitive' }, role: { in: ['DONOR', 'ORPHANAGE', 'VOLUNTEER'] } }, select: { id: true } });
    if (!user) return false;
    const now = new Date();
    await tx.signupVerification.update({ where: { email: row.email }, data: { browser_digest: digest(authorization), code_digest: null, verified_at: now, expires_at: new Date(+now + lifetime) } });
    return true;
  });
  if (!result) throw invalid();
  return authorization;
}

export async function resetPassword(cookie: string, password: string) {
  await validatePassword(password);
  const browser = digest(cookie);
  const hash = await bcrypt.hash(password, 12);
  const result = await db().$transaction(async tx => {
    const row = await tx.signupVerification.findFirst({ where: { browser_digest: browser, email: { startsWith: 'password-reset:' } } });
    if (!row) return false;
    await lock(tx, row.email);
    const current = await tx.signupVerification.findUnique({ where: { email: row.email } });
    if (!current || current.browser_digest !== browser || !current.verified_at || current.code_digest || !current.password_hash || current.expires_at <= new Date()) return false;
    const user = await lockedUser(tx, current.password_hash);
    if (!user || user.role === 'ADMIN' || user.email.toLowerCase() !== row.email.slice('password-reset:'.length)) return false;
    await tx.user.update({ where: { id: user.id }, data: { password_hash: hash, password_policy_version: 1 } });
    await tx.session.updateMany({ where: { user_id: user.id, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'PASSWORD_RESET' } });
    await tx.authToken.updateMany({ where: { user_id: user.id, consumed_at: null }, data: { consumed_at: new Date() } });
    await tx.signupVerification.delete({ where: { email: row.email } });
    await tx.$queryRaw`SELECT pg_notify('foodguard_session_replaced', ${user.id})::text AS notified`;
    return true;
  });
  if (!result) throw expired();
}
