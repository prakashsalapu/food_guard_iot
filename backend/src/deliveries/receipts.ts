import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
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

const unavailable = () => new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Delivery verification is unavailable.');
function digest(id: string, otp: string) {
  if (!env.JWT_SECRET) throw unavailable();
  return createHmac('sha256', env.JWT_SECRET)
    .update('foodguard/receipt/' + id + '/' + otp)
    .digest('hex');
}
export async function issueCode(
  p: Principal,
  id: string,
  trace: string,
  confirmation: { manualSafetyConfirmed: true; inspection?: string },
) {
  demoChallenge.parse(confirmation);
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
      otp = randomInt(1000000).toString().padStart(6, '0');
    await tx.receiptChallenge.create({
      data: {
        id: challenge,
        delivery_id: id,
        orphanage_id: p.id,
        code_digest: digest(challenge, otp),
        expires_at: new Date(+at + 600000),
      },
    });
    if (confirmation) await event(tx, j, p.id, trace, 'delivery-updated', 'Recipient manual safety confirmation [' + challenge + ']: ' + (confirmation.inspection ?? 'Food received and inspected.'));
    return { deliveryCode: otp, expiresAt: new Date(+at + 600000).toISOString() };
  });
  if (!result) throw conflict();
  return result;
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
  const inspection = await tx.auditLog.findFirst({ where: { entity_type: 'DELIVERY', entity_id: j.id, actor_id: j.orphanage_id, reason: { startsWith: 'Recipient manual safety confirmation [' + c.id + ']: ' } }, select: { id: true } });
  if (!inspection) return false;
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
