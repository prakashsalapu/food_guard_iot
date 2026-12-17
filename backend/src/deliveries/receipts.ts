import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';
import type { Principal } from '../auth/middleware.js';
import type { Tx } from '../donations/repository.js';
import {
  conflict,
  denied,
  lockedJob,
  now,
  operation,
  type Job,
} from './repository.js';
import { enforceHold } from './monitoring.js';
import { demoChallenge } from './schemas.js';
import { event } from './repository.js';

export const demoHandover = () => !env.IOT_REQUIRED && env.SUPERVISED_DEMO && env.NODE_ENV !== 'production';

const unavailable = () =>
  new AuthError(
    503,
    'TEMPORARILY_UNAVAILABLE',
    'Receipt email is unavailable.',
  );
function digest(id: string, otp: string) {
  if (!env.JWT_SECRET) throw unavailable();
  return createHmac('sha256', env.JWT_SECRET)
    .update('foodguard/receipt/' + id + '/' + otp)
    .digest('hex');
}
export const receiptMail = {
  async send(to: string, otp: string) {
    if (!env.RECEIPT_EMAIL_FROM || !env.RECEIPT_SMTP_URL) throw unavailable();
    const url = new URL(env.RECEIPT_SMTP_URL);
    const transport = nodemailer.createTransport({
      host: url.hostname,
      port: Number(url.port || 465),
      secure: true,
      auth: url.username
        ? {
            user: decodeURIComponent(url.username),
            pass: decodeURIComponent(url.password),
          }
        : undefined,
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
    try {
      await transport.sendMail({
        from: env.RECEIPT_EMAIL_FROM,
        to,
        subject: 'FoodGuard receipt verification',
        text:
          'Your FoodGuard receipt code is ' +
          otp +
          '. It expires in 10 minutes.',
      });
    } catch {
      throw unavailable();
    } finally {
      transport.close();
    }
  },
};
export async function issueCode(
  p: Principal,
  id: string,
  trace: string,
  send = receiptMail.send,
  confirmation?: { manualSafetyConfirmed: true; inspection: string },
) {
  if (demoHandover()) demoChallenge.parse(confirmation);
  const result = await operation(p, ['ORPHANAGE'], async (tx) => {
    const j = await lockedJob(tx, id);
    if (j.orphanage_id !== p.id) throw denied();
    await enforceHold(tx, j, trace);
    if (j.status !== 'IN_TRANSIT') return null;
    const at = await now(tx);
    const last = await tx.receiptChallenge.findFirst({
      where: { delivery_id: id },
      orderBy: { expires_at: 'desc' },
    });
    if (last && +last.expires_at - 540000 > +at)
      throw new AuthError(
        429,
        'RATE_LIMITED',
        'Request a new code after 60 seconds.',
      );
    await tx.receiptChallenge.updateMany({
      where: { delivery_id: id, invalidated_at: null, used_at: null },
      data: { invalidated_at: at },
    });
    const challenge = randomUUID(),
      otp = randomInt(demoHandover() ? 10000 : 1000000).toString().padStart(demoHandover() ? 4 : 6, '0');
    await tx.receiptChallenge.create({
      data: {
        id: challenge,
        delivery_id: id,
        orphanage_id: p.id,
        code_digest: digest(challenge, otp),
        expires_at: new Date(+at + 600000),
      },
    });
    if (demoHandover()) await event(tx, j, p.id, trace, 'delivery-updated', 'Recipient manual safety confirmation: ' + confirmation!.inspection);
    const { email } = await tx.user.findUniqueOrThrow({
      where: { id: p.id },
      select: { email: true },
    });
    return { email, otp, expiresAt: new Date(+at + 600000).toISOString() };
  });
  if (!result) throw conflict();
  if (demoHandover()) return { demoCode: result.otp, expiresAt: result.expiresAt };
  await send(result.email, result.otp);
  return {};
}
export async function verifyCode(tx: Tx, j: Job, otp: string) {
  const at = await now(tx);
  const c = await tx.receiptChallenge.findFirst({
    where: {
      delivery_id: j.id,
      orphanage_id: j.orphanage_id,
      expires_at: { gt: at },
      used_at: null,
      invalidated_at: null,
      attempts: { lt: 5 },
    },
  });
  if (!c) return false;
  const actual = Buffer.from(digest(c.id, otp)),
    expected = Buffer.from(c.code_digest);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    await tx.receiptChallenge.update({
      where: { id: c.id },
      data: {
        attempts: { increment: 1 },
        ...(c.attempts >= 4 ? { invalidated_at: at } : {}),
      },
    });
    return false;
  }
  await tx.receiptChallenge.update({
    where: { id: c.id },
    data: { used_at: at },
  });
  return true;
}
