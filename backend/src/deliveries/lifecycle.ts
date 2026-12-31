import { arrivalForJob, arrivalPermitsAction, demoArrivalBypass } from './arrival.js';
import { createHmac } from 'node:crypto';
import type { z } from 'zod';
import { Prisma, type DeliveryStatus } from '../generated/prisma/client.js';
import type { Principal } from '../auth/middleware.js';
import { AuthError } from '../auth/service.js';
import { env } from '../config/env.js';
import type { Tx } from '../donations/repository.js';
import * as s from './schemas.js';
import {
  conflict,
  denied,
  endPair,
  event,
  lockedJob,
  nearbyWhere,
  now,
  operation,
  related,
  roles,
  summary,
  type Job,
} from './repository.js';
import { enforceHold, monitoring, monitoringOnlyHold } from './monitoring.js';
import { verifyCode } from './receipts.js';
import { checklistOf, headingRecorded, heldStage } from './progress.js';
import { recoverRequirement, syncRequirementFromDelivery } from '../allocation/requirement-status.js';

type Command =
  | { action: 'claim' | 'heading' | 'transit'; body: Record<string, never> }
  | { action: 'pickup'; body: z.output<typeof s.pickup> }
  | { action: 'release' | 'hold'; body: { reason: string } }
  | { action: 'resume'; body: z.output<typeof s.review> }
  | { action: 'manual-resume'; body: z.output<typeof s.manualResume> }
  | { action: 'volunteer-receipt'; body: z.output<typeof s.receipt> }
  | { action: 'reject'; body: z.output<typeof s.rejection> };

const allowed: Record<Command['action'], DeliveryStatus[]> = {
  claim: ['AWAITING_CLAIM'],
  heading: ['ASSIGNED'],
  transit: ['PICKED_UP'],
  release: ['ASSIGNED'],
  pickup: ['ASSIGNED'],
  hold: ['PICKED_UP', 'IN_TRANSIT'],
  resume: ['HOLD'],
  'manual-resume': ['HOLD'],
  'volunteer-receipt': ['IN_TRANSIT'],
  reject: ['PICKED_UP', 'IN_TRANSIT', 'HOLD'],
};
export function canAct(p: Principal, j: Job, action: Command['action']) {
  switch (action) {
    case 'claim':
      return p.role === 'VOLUNTEER';
    case 'release':
      return (
        p.role === 'ADMIN' ||
        (p.role === 'VOLUNTEER' && j.volunteer_id === p.id)
      );
    case 'pickup':
    case 'heading':
    case 'transit':
      return p.role === 'VOLUNTEER' && j.volunteer_id === p.id;
    case 'hold':
      return related(p, j);
    case 'resume':
      return p.role === 'ADMIN';
    case 'manual-resume':
      return p.role === 'VOLUNTEER' && j.volunteer_id === p.id;
    case 'volunteer-receipt':
      return p.role === 'VOLUNTEER' && p.id === j.volunteer_id;
    case 'reject':
      return (
        (p.role === 'ORPHANAGE' && p.id === j.orphanage_id) ||
        (p.role === 'ADMIN' && j.status === 'HOLD')
      );
  }
}
export function actions(p: Principal, j: Job) {
  return (Object.keys(allowed) as Command['action'][]).filter(
    (a) => allowed[a].includes(j.status) && canAct(p, j, a) &&
      (a !== 'pickup' || headingRecorded(j)) && (a !== 'heading' || !headingRecorded(j)),
  );
}
async function claim(tx: Tx, j: Job, p: Principal) {
  await tx.$queryRaw`SELECT user_id FROM profiles WHERE user_id=${p.id}::uuid FOR UPDATE`;
  const busy = await tx.delivery.findFirst({ where: { volunteer_id: p.id, status: { in: ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'] } }, select: { id: true, status: true } });
  if (busy) throw conflict(`You already have delivery ${busy.id} (${busy.status}). Complete or safely close it before claiming another task. Held deliveries require safety review.`);
  const eligible = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM users WHERE id IN
    (${j.donation.donor_id}::uuid,${j.orphanage_id}::uuid) AND (approval='APPROVED' OR (approval='PENDING' AND verified_at IS NOT NULL)) ORDER BY id FOR SHARE`;
  if (eligible.length !== 2)
    throw conflict('Reservation participants are unavailable.');
  const rows = await tx.$queryRaw<
    { id: string }[]
  >(Prisma.sql`UPDATE deliveries j SET status='ASSIGNED',volunteer_id=${p.id}::uuid,version=j.version+1
    FROM donations d,food_requests r,profiles p WHERE j.id=${j.id}::uuid AND d.id=j.donation_id AND r.id=j.request_id AND p.user_id=${p.id}::uuid
    AND ${nearbyWhere(p.id, env.MATCH_RADIUS_M)} RETURNING j.id`);
  if (!rows.length) throw conflict('Delivery is unavailable to claim.');
  j.volunteer_id = p.id;
}
async function pickup(
  tx: Tx,
  j: Job,
  body: z.output<typeof s.pickup>,
  p: Principal,
  trace: string,
) {
  const at = await now(tx);
  let ruleId: string;
  const [device] = await tx.$queryRaw<
      { mode: string; enabled: boolean }[]
    >`SELECT dev.mode, dev.enabled FROM device_assignments a JOIN iot_devices dev ON dev.id=a.device_id
      WHERE a.delivery_id=${j.id}::uuid AND a.end_at IS NULL FOR SHARE OF dev`;
  if (!body.manualSafetyConfirmed) throw conflict('Manual food safety confirmation is required.');
  let rule: { id: string } | null = null;
  if (device && device.enabled && device.mode === env.DEVICE_ENVIRONMENT) {
    const demo = device.mode === 'SIMULATED';
    rule = await tx.riskRule.findFirst({
      where: {
        category: j.donation.category,
        demo,
        effective_at: { lte: at },
        ...(demo ? { version: 'DEMO-1' } : {}),
      },
      orderBy: [{ effective_at: 'desc' }, { id: 'desc' }],
    });
  }
  if (rule) {
    ruleId = rule.id;
  } else {
    // The existing custody constraint requires a rule reference. This records a
    // manual inspection policy, without inventing sensor thresholds or readings.
    const policy = { category: j.donation.category, version: 'MANUAL-DEMO-1' };
    const rule = await tx.riskRule.upsert({
      where: { category_version: policy },
      create: { ...policy, demo: true, effective_at: at, parameters: { manualVerificationRequired: true, telemetryAvailable: false } },
      update: {},
    });
    ruleId = rule.id;
  }
  await tx.delivery.update({
    where: { id: j.id },
    data: {
      status: 'PICKED_UP',
      version: { increment: 1 },
      pickup_at: at,
      rule_id: ruleId,
      checklist: { ...(j.checklist && typeof j.checklist === 'object' && !Array.isArray(j.checklist) ? j.checklist : {}), ...body.checklist, manualSafetyConfirmed: body.manualSafetyConfirmed },
      packaging: body.packagingCondition,
    },
  });
  await changeLot(tx, j, 'IN_DELIVERY', p, trace);
}
async function changeLot(
  tx: Tx,
  j: Job,
  to: 'IN_DELIVERY' | 'DISTRIBUTED' | 'REJECTED',
  p: Principal,
  trace: string,
) {
  const changed =
    await tx.$executeRaw(Prisma.sql`UPDATE donations SET status=${to}::"DonationStatus",version=version+1
    WHERE id=${j.donation_id}::uuid AND status=${to === 'IN_DELIVERY' ? 'RESERVED' : 'IN_DELIVERY'}::"DonationStatus"
    ${to === 'REJECTED' ? Prisma.empty : Prisma.sql`AND use_by>clock_timestamp()`}`);
  if (!changed) throw conflict('Lot expired or changed.');
  await tx.auditLog.create({
    data: {
      entity_type: 'DONATION',
      entity_id: j.donation_id,
      actor_id: p.id,
      request_id: trace,
      from_state: j.donation.status,
      to_state: to,
      reason: 'Delivery custody updated.',
    },
  });
}
async function finish(
  tx: Tx,
  j: Job,
  c: Extract<Command, { action: 'volunteer-receipt' | 'reject' }>,
  p: Principal,
  trace: string,
) {
  if (
    (c.body.unit !== undefined && c.body.unit !== j.donation.unit) ||
    (c.body.quantity !== undefined && !j.donation.quantity.equals(c.body.quantity))
  )
    throw conflict('Receipt must reconcile the full reserved lot.');
  if (c.action !== 'reject' && !(await verifyCode(tx, j, c.body.otp)))
    return new AuthError(
      400,
      'INVALID_OTP',
      'Receipt code is invalid or expired.',
    );
  const accepted = c.action !== 'reject';
  await tx.wasteRecord.create({
    data: {
      delivery_id: j.id,
      unit: j.donation.unit,
      accepted_quantity: accepted ? j.donation.quantity : 0,
      rejected_quantity: accepted ? 0 : j.donation.quantity,
      ...(c.action === 'reject'
        ? { reason: c.body.reason, disposal_outcome: c.body.disposalOutcome }
        : {}),
    },
  });
  if (accepted) {
    const m = await monitoring(tx, j.id);
    if (m.cause || m.critical)
      throw conflict('Delivery requires safety review.');
  }
  await changeLot(tx, j, accepted ? 'DISTRIBUTED' : 'REJECTED', p, trace);
  const at = await now(tx);
  await endPair(tx, j.id);
  await tx.receiptChallenge.updateMany({
    where: { delivery_id: j.id, used_at: null, invalidated_at: null },
    data: { invalidated_at: at },
  });
  await tx.delivery.update({
    where: { id: j.id },
    data: {
      status: accepted ? 'DELIVERED' : 'REJECTED',
      completed_at: at,
      version: { increment: 1 },
    },
  });
}
export async function run(
  p: Principal,
  id: string,
  c: Command,
  trace: string,
  key?: string,
) {
  const result = await operation(p, roles, async (tx) => {
    const j = await lockedJob(tx, id);
    const lookup = {
      actor_id: p.id,
      route: '/deliveries/' + id + '/' + c.action,
      key: key ?? '',
    };
    // A keyed digest also protects the small OTP space in retained command fingerprints.
    const hash = key
      ? createHmac('sha256', env.JWT_SECRET!)
          .update(JSON.stringify(c.body))
          .digest('hex')
      : '';
    if (key) {
      const prior = await tx.idempotencyKey.findUnique({
        where: { actor_id_route_key: lookup },
      });
      if (prior && prior.expires_at > (await now(tx))) {
        if (!related(p, j)) throw denied();
        if (prior.request_digest !== hash)
          throw conflict('Key was used for a different command.');
        return prior.result_body;
      }
    }
    if (!canAct(p, j, c.action)) throw denied();
    if (c.action === 'claim' && j.volunteer_id === p.id && j.status === 'ASSIGNED') return summary(j);
    if (c.action === 'claim' && j.volunteer_id && j.volunteer_id !== p.id && ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(j.status)) {
      const notified = await tx.notification.count({ where: { owner_id: p.id, kind: 'DELIVERY_AVAILABLE', resource_id: id } });
      if (notified)
        throw new AuthError(409, 'TASK_ALREADY_ASSIGNED', 'Another volunteer has accepted this delivery.');
    }
    const m = await enforceHold(tx, j, trace);
    if (
      !allowed[c.action].includes(j.status) ||
      j.request.status !== 'ACCEPTED'
    )
      return conflict();
    if (
      ['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(j.status) &&
      j.donation.status !== 'IN_DELIVERY'
    )
      return conflict('Lot custody is inconsistent.');
    if (
      ['ASSIGNED', 'AWAITING_CLAIM'].includes(j.status) &&
      (j.donation.status !== 'RESERVED' || j.donation.use_by <= (await now(tx)))
    )
      return conflict('Reservation expired or changed.');
    if (c.action === 'pickup' && !headingRecorded(j)) return conflict('Record heading to pickup before confirming pickup.');
    if (c.action === 'pickup' || c.action === 'volunteer-receipt') {
      const bypass = demoArrivalBypass() && c.body.arrivalConfirmed === true;
      const arrival = bypass ? null : await arrivalForJob(tx, j, c.action === 'pickup' ? 'pickup' : 'dropoff');
      if (arrival && !arrivalPermitsAction(arrival.status))
        return conflict('A fresh, accurate GPS location within 50 metres of the assigned destination is required.');
    }
    let to: DeliveryStatus, reason: string;
    switch (c.action) {
      case 'heading': {
        const checklist = j.checklist && typeof j.checklist === 'object' && !Array.isArray(j.checklist) ? j.checklist : {};
        if (checklist.headingToPickupAt) return conflict('Already heading to pickup.');
        await tx.delivery.update({ where: { id }, data: { checklist: { ...checklist, headingToPickupAt: (await now(tx)).toISOString() }, version: { increment: 1 } } });
        to = 'ASSIGNED';
        reason = 'Volunteer heading to pickup.';
        break;
      }
      case 'transit':
        if (m.cause || m.critical) return conflict('Delivery requires safety review.');
        await tx.delivery.update({ where: { id }, data: { status: 'IN_TRANSIT', version: { increment: 1 }, checklist: { ...checklistOf(j), resumedAt: null, transitAt: (await now(tx)).toISOString() } } });
        to = 'IN_TRANSIT';
        reason = 'Volunteer started transit.';
        break;
      case 'claim':
        await claim(tx, j, p);
        to = 'ASSIGNED';
        reason = 'Volunteer claimed delivery.';
        break;
      case 'release':
        await endPair(tx, id);
        await tx.delivery.update({
          where: { id },
          data: {
            volunteer_id: null,
            checklist: Prisma.DbNull,
            status: 'AWAITING_CLAIM',
            version: { increment: 1 },
          },
        });
        to = 'AWAITING_CLAIM';
        reason = c.body.reason;
        break;
      case 'pickup':
        if (m.critical) return conflict('Delivery requires safety review.');
        s.pickup.parse(c.body);
        await pickup(tx, j, c.body, p, trace);
        to = 'PICKED_UP';
        reason = m.paired ? 'Monitored custody started.' : 'Manual safety confirmation recorded; custody started.';
        break;
      case 'manual-resume': {
        s.manualResume.parse(c.body);
        const latest = await tx.auditLog.findFirst({ where: { entity_type: 'DELIVERY', entity_id: id, to_state: 'HOLD', OR: [{ from_state: { not: 'HOLD' } }, { from_state: null }] }, orderBy: [{ timestamp: 'desc' }, { id: 'desc' }], select: { reason: true, from_state: true, actor_id: true } });
        if (!latest || latest.actor_id !== null || !monitoringOnlyHold(latest.reason) || !['PICKED_UP', 'IN_TRANSIT'].includes(latest.from_state ?? '') || m.cause || m.critical)
          return conflict('This hold requires an authorized safety review.');
        to = latest.from_state as 'PICKED_UP' | 'IN_TRANSIT';
        reason = 'Manual safety inspection after monitoring-only hold: ' + c.body.inspection;
        await tx.delivery.update({ where: { id }, data: { status: to, version: { increment: 1 }, checklist: { ...checklistOf(j), manualSafetyConfirmed: true, resumedAt: (await now(tx)).toISOString() } } });
        break;
      }
      case 'hold':
      case 'resume':
        if (
          c.action === 'resume' &&
          (m.cause || m.critical)
        )
          return conflict(
            'Delivery requires safety review.',
          );
        if (c.action === 'resume') {
          const history = await tx.auditLog.findMany({ where: { entity_type: 'DELIVERY', entity_id: id, to_state: { in: ['HOLD', 'IN_TRANSIT'] } }, select: { from_state: true, to_state: true, timestamp: true }, orderBy: [{ timestamp: 'asc' }, { id: 'asc' }] });
          to = heldStage(j, history);
        } else to = 'HOLD';
        reason = 'reason' in c.body ? c.body.reason : JSON.stringify(c.body);
        await tx.delivery.update({
          where: { id },
          data: { status: to, version: { increment: 1 }, checklist: { ...checklistOf(j), ...(c.action === 'hold' ? { heldStage: j.status } : { resumedAt: (await now(tx)).toISOString() }) } },
        });
        break;
      case 'volunteer-receipt':
      case 'reject': {
        if (c.action === 'volunteer-receipt') s.receipt.parse(c.body);
        if (
          c.action !== 'reject' &&
          (m.cause || m.critical)
        )
          return conflict('Delivery requires safety review.');
        const failure = await finish(tx, j, c, p, trace);
        if (failure) return failure;
        to = c.action !== 'reject' ? 'DELIVERED' : 'REJECTED';
        reason = c.action === 'reject' ? c.body.inspection : 'Recipient OTP verified; delivery completed.';
        break;
      }
    }
    if (c.action === 'reject') await recoverRequirement(tx, id, p.id, trace);
    await syncRequirementFromDelivery(tx, id, c.action, p.id, trace);
    const updated = await event(
      tx,
      j,
      p.id,
      trace,
      'delivery-updated',
      reason,
      c.action === 'heading' ? 'HEADING_TO_PICKUP' : (c.action === 'resume' || c.action === 'manual-resume') ? 'RESUMED' : to,
      j.status,
    );
    const response = summary(updated);
    if (key) {
      const saved = {
        result_body: response,
        request_digest: hash,
        result_reference: id,
        result_status: 200,
        expires_at: new Date(+(await now(tx)) + 86400000),
      };
      await tx.idempotencyKey.upsert({
        where: { actor_id_route_key: lookup },
        create: { ...lookup, ...saved },
        update: saved,
      });
    }
    return response;
  });
  // Returning the domain error through the transaction commits new holds and failed OTP counters.
  if (result instanceof AuthError) throw result;
  return result;
}
