import { createHmac, randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { db, type Tx } from './repository.js';
import { digest, newRefresh } from './security.js';
import { AuthError } from './service.js';

const codeLifetime = 10 * 60_000;
const proofLifetime = 30 * 60_000;
const cooldown = 60_000;
const hour = 60 * 60_000;
const invalid = () => new AuthError(400, 'CODE_INVALID', 'The code is invalid or expired. Request a new code and try again.');
const unavailable = () => new AuthError(503, 'EMAIL_UNAVAILABLE', 'We could not send the verification email. Please try again later.');
function codeDigest(email: string, code: string) {
  if (!env.JWT_SECRET) throw unavailable();
  return createHmac('sha256', env.JWT_SECRET).update(`signup:${email}:${code}`).digest('hex');
}
async function lock(tx: Tx, email: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`signup:${email}`}, 0))`;
}
async function deliver(email: string, code: string) {
  const { GMAIL_SENDER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN } = env;
  if (GMAIL_SENDER?.toLowerCase() !== 'foodguard.iot@gmail.com' || !GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET || !GMAIL_REFRESH_TOKEN) throw unavailable();
  try {
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: GMAIL_CLIENT_ID, client_secret: GMAIL_CLIENT_SECRET, refresh_token: GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tokenResponse.ok) throw new Error('OAuth failed');
    const token = await tokenResponse.json() as { access_token?: unknown };
    if (typeof token.access_token !== 'string') throw new Error('Missing token');
    const message = [`From: ${GMAIL_SENDER}`, `To: ${email}`, 'Subject: Your FoodGuard verification code', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '', `Your FoodGuard verification code is ${code}. It expires in 10 minutes.`, 'If you did not request this code, you can ignore this email.'].join('\r\n');
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: Buffer.from(message).toString('base64url') }), signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error('Gmail failed');
  } catch { throw unavailable(); }
}
export async function sendCode(email: string) {
  if (!env.GMAIL_SENDER || !env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN || !env.JWT_SECRET) throw unavailable();
  // Keep recent rows for the hourly send limit; discard old expired signup state.
  const cutoff = new Date(Date.now() - hour);
  await db().signupVerification.deleteMany({ where: { expires_at: { lt: cutoff }, sent_at: { lt: cutoff } } });
  const cookie = newRefresh();
  const browser = digest(cookie);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  await db().$transaction(async tx => {
    await lock(tx, email);
    const existing = await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } });
    if (existing) throw new AuthError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    const previous = await tx.signupVerification.findUnique({ where: { email } });
    if (previous && +now - +previous.sent_at < cooldown) throw new AuthError(429, 'RESEND_COOLDOWN', 'Please wait one minute before requesting another code.');
    const sameWindow = previous && +now - +previous.window_start < hour;
    if (sameWindow && previous.send_count >= 5) throw new AuthError(429, 'RATE_LIMITED', 'Too many codes requested. Please try again later.');
    const data = { browser_digest: browser, code_digest: codeDigest(email, code), expires_at: new Date(+now + codeLifetime), sent_at: now, window_start: sameWindow ? previous.window_start : now, send_count: sameWindow ? previous.send_count + 1 : 1, attempts: 0, verified_at: null, password_hash: null };
    await tx.signupVerification.upsert({ where: { email }, create: { email, ...data }, update: data });
  });
  try { await deliver(email, code); }
  catch (error) {
    await db().signupVerification.updateMany({ where: { email, browser_digest: browser }, data: { code_digest: null } });
    throw error;
  }
  return cookie;
}
export async function verifyCode(cookie: string, code: string) {
  const browser = digest(cookie);
  const result = await db().$transaction(async tx => {
    const row = await tx.signupVerification.findFirst({ where: { browser_digest: browser } });
    if (!row) return false;
    await lock(tx, row.email);
    const current = await tx.signupVerification.findUnique({ where: { email: row.email } });
    const now = new Date();
    if (!current || current.browser_digest !== browser || !current.code_digest || current.expires_at <= now || current.attempts >= 5) return false;
    if (current.code_digest !== codeDigest(row.email, code)) {
      await tx.signupVerification.update({ where: { email: row.email }, data: { attempts: { increment: 1 } } });
      return false;
    }
    await tx.signupVerification.update({ where: { email: row.email }, data: { code_digest: null, verified_at: now, expires_at: new Date(+now + proofLifetime) } });
    return true;
  });
  if (!result) throw invalid();
}
export async function setSignupPassword(cookie: string, password: string) {
  const browser = digest(cookie);
  const hash = await bcrypt.hash(password, 12);
  const now = new Date();
  const result = await db().signupVerification.updateMany({ where: { browser_digest: browser, verified_at: { not: null }, expires_at: { gt: now }, password_hash: null }, data: { password_hash: hash } });
  if (result.count !== 1) throw new AuthError(403, 'VERIFICATION_REQUIRED', 'Email verification expired. Start signup again.');
}
export async function consumeVerification(tx: Tx, cookie: string) {
  const browser = digest(cookie);
  const row = await tx.signupVerification.findFirst({ where: { browser_digest: browser } });
  if (!row) throw new AuthError(403, 'VERIFICATION_REQUIRED', 'Verify your email and create a password before registering.');
  await lock(tx, row.email);
  const current = await tx.signupVerification.findUnique({ where: { email: row.email } });
  if (!current || current.browser_digest !== browser || !current.verified_at || !current.password_hash || current.expires_at <= new Date()) throw new AuthError(403, 'VERIFICATION_REQUIRED', 'Email verification expired. Start signup again.');
  await tx.signupVerification.delete({ where: { email: row.email } });
  return { email: row.email, passwordHash: current.password_hash, verifiedAt: current.verified_at };
}
