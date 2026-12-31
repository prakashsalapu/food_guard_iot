import { createHmac, randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import MailComposer from 'nodemailer/lib/mail-composer';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { db, type Tx } from './repository.js';
import { digest, newRefresh } from './security.js';
import { AuthError } from './service.js';
import { validatePassword } from './password-policy.js';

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
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
async function verificationMessage(sender: string, email: string, code: string, purpose: 'verify' | 'reset' = 'verify') {
  const heading = purpose === 'reset' ? 'Reset your password' : 'Verify your email';
  const introduction = purpose === 'reset' ? 'Enter this code to reset your FoodGuard password.' : 'Enter this code to verify your FoodGuard email address.';
  const expiry = `This code expires in ${codeLifetime / 60_000} minutes.`;
  const safety = 'If you didn’t request this code, you can safely ignore this email. Never share your verification code with anyone.';
  const text = [heading, '', introduction, '', code, '', expiry, '', safety, '', 'FoodGuard · Account security'].join('\n');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background-color:#f3f7f4;font-family:Arial,Helvetica,sans-serif;color:#183c2e;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background-color:#f3f7f4;">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:separate;max-width:560px;background-color:#ffffff;border:1px solid #dce8df;border-radius:16px;">
        <tr><td style="padding:32px 28px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
            <td style="padding-right:10px;"><img src="https://food-guard-iot.vercel.app/icons/icon-192.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:8px;"></td>
            <td style="font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;letter-spacing:-0.4px;color:#123c2c;">FoodGuard<span style="color:#69a944;">.</span></td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:36px 28px 0;font-family:Arial,Helvetica,sans-serif;">
          <h1 style="margin:0 0 14px;font-size:26px;line-height:1.25;letter-spacing:-0.5px;color:#123c2c;">${escapeHtml(heading)}</h1>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#496458;">${escapeHtml(introduction)}</p>
        </td></tr>
        <tr><td style="padding:28px 28px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:separate;background-color:#f0f8f1;border:1px solid #d6ead8;border-radius:12px;">
            <tr><td align="center" style="padding:22px 12px;font-family:Arial,Helvetica,sans-serif;font-size:36px;font-weight:bold;line-height:1.2;letter-spacing:6px;color:#174c33;">${escapeHtml(code)}</td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:16px 28px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#42624f;">${escapeHtml(expiry)}</td></tr>
        <tr><td style="padding:28px 28px 32px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.65;color:#62766a;">${escapeHtml(safety)}</td></tr>
        <tr><td style="padding:20px 28px;border-top:1px solid #e8efea;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#7a8e81;">FoodGuard &middot; Account security</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
  return new MailComposer({ from: { name: 'FoodGuard', address: sender }, to: email,
    subject: purpose === 'reset' ? 'Your FoodGuard password reset code' : 'Your FoodGuard verification code', text, html, textEncoding: 'base64' }).compile().build();
}
// Only the verified, credential-free local mobile runner may enable this sink.
export function mobileMailpitEnabled() {
  if (process.env.FG_MOBILE_TEST !== '1') return false;
  let target: URL;
  try { target = new URL(env.DATABASE_URL ?? ''); } catch { throw unavailable(); }
  if (env.NODE_ENV !== 'test' || target.hostname !== '127.0.0.1' || (target.port && target.port !== '5432') || target.username !== 'foodguard_mobile_test' || target.pathname !== '/foodguard_mobile_test' || target.search || target.hash || env.DATABASE_URL !== process.env.FG_TEST_DATABASE_URL) throw unavailable();
  return true;
}
export function testMailRecipientAllowed(email: string) { return /^[a-z0-9][a-z0-9._+-]*\.foodguard-test@gmail\.com$/i.test(email); }
export function signupMailConfigured() {
  if (mobileMailpitEnabled()) return !!env.JWT_SECRET;
  return !!(env.GMAIL_SENDER && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN && env.JWT_SECRET);
}
export async function deliver(email: string, code: string, purpose: 'verify' | 'reset' = 'verify') {
  if (mobileMailpitEnabled()) {
    if (!testMailRecipientAllowed(email)) throw unavailable();
    try { const raw = await verificationMessage('test@foodguard.invalid', email, code, purpose); await nodemailer.createTransport({ host: '127.0.0.1', port: 1025, secure: false }).sendMail({ envelope: { from: 'test@foodguard.invalid', to: email }, raw }); return; }
    catch { throw unavailable(); }
  }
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
    const message = await verificationMessage(GMAIL_SENDER, email, code, purpose);
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: message.toString('base64url') }), signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error('Gmail failed');
  } catch { throw unavailable(); }
}
export async function sendCode(email: string) {
  if (!signupMailConfigured() || (mobileMailpitEnabled() && !testMailRecipientAllowed(email))) throw unavailable();
  // Keep recent rows for the hourly send limit; discard old expired signup state.
  const cutoff = new Date(Date.now() - hour);
  await db().signupVerification.deleteMany({ where: { expires_at: { lt: cutoff }, sent_at: { lt: cutoff } } });
  const cookie = newRefresh();
  const browser = digest(cookie);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  const existing = await db().$transaction(async tx => {
    await lock(tx, email);
    const existing = await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } });
    const previous = await tx.signupVerification.findUnique({ where: { email } });
    if (previous && +now - +previous.sent_at < cooldown) throw new AuthError(429, 'RESEND_COOLDOWN', 'Please wait one minute before requesting another code.');
    const sameWindow = previous && +now - +previous.window_start < hour;
    if (sameWindow && previous.send_count >= 5) throw new AuthError(429, 'RATE_LIMITED', 'Too many codes requested. Please try again later.');
    const data = { browser_digest: browser, code_digest: codeDigest(email, code), expires_at: new Date(+now + codeLifetime), sent_at: now, window_start: sameWindow ? previous.window_start : now, send_count: sameWindow ? previous.send_count + 1 : 1, attempts: 0, verified_at: null, password_hash: null };
    await tx.signupVerification.upsert({ where: { email }, create: { email, ...data }, update: data });
    return !!existing;
  });
  // The same response and timing apply to existing and new addresses.
  if (!existing) void deliver(email, code).catch(async () => {
    await db().signupVerification.updateMany({ where: { email, browser_digest: browser }, data: { code_digest: null } });
  }).catch(() => {});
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
  await validatePassword(password);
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

// Account challenges use a separate key space from signup email addresses.
export async function sendAccountCode(userId: string) {
  const key = `account:${userId}`;
  const marker = digest(newRefresh());
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  const address = await db().$transaction(async tx => {
    await lock(tx, key);
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
    if (user.verified_at) throw new AuthError(409, 'ALREADY_VERIFIED', 'Email is already verified.');
    const previous = await tx.signupVerification.findUnique({ where: { email: key } });
    if (previous && +now - +previous.sent_at < cooldown) throw new AuthError(429, 'RESEND_COOLDOWN', 'Please wait one minute before requesting another code.');
    const sameWindow = previous && +now - +previous.window_start < hour;
    if (sameWindow && previous.send_count >= 5) throw new AuthError(429, 'RATE_LIMITED', 'Too many codes requested. Please try again later.');
    const data = { browser_digest: marker, code_digest: codeDigest(`${key}:${user.email}`, code), expires_at: new Date(+now + codeLifetime), sent_at: now, window_start: sameWindow ? previous.window_start : now, send_count: sameWindow ? previous.send_count + 1 : 1, attempts: 0, verified_at: null, password_hash: null };
    await tx.signupVerification.upsert({ where: { email: key }, create: { email: key, ...data }, update: data });
    return user.email;
  });
  try { await deliver(address, code); }
  catch (error) {
    await db().signupVerification.updateMany({ where: { email: key, browser_digest: marker }, data: { code_digest: null } });
    throw error;
  }
}

export async function verifyAccountCode(userId: string, code: string) {
  const key = `account:${userId}`;
  const valid = await db().$transaction(async tx => {
    await lock(tx, key);
    const user = await tx.user.findUnique({ where: { id: userId } });
    const row = await tx.signupVerification.findUnique({ where: { email: key } });
    if (!user || !row || !row.code_digest || row.expires_at <= new Date() || row.attempts >= 5) return false;
    if (row.code_digest !== codeDigest(`${key}:${user.email}`, code)) {
      await tx.signupVerification.update({ where: { email: key }, data: { attempts: { increment: 1 } } });
      return false;
    }
    const changed = await tx.user.updateMany({ where: { id: userId, email: user.email, verified_at: null }, data: { verified_at: new Date() } });
    if (!changed.count && !user.verified_at) return false;
    await tx.signupVerification.delete({ where: { email: key } });
    return true;
  });
  if (!valid) throw invalid();
}
