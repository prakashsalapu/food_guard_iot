import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type TokenMessage } from 'firebase-admin/messaging';
import { env } from '../config/env.js';
import { getPrisma } from '../database/client.js';
import { operationalEligibility } from '../auth/eligibility.js';
import { notificationPath, revealToken } from './push-security.js';
import { isDisposableEmail } from '../auth/email-policy.js';

// Fan out the existing committed inbox. No Firebase calls occur inside domain transactions.
export async function dispatchPush(dependencies: { db?: ReturnType<typeof getPrisma>; send?: (message: TokenMessage) => Promise<unknown> } = {}) {
  if (!env.FCM_ENABLED || !env.JWT_SECRET) return;
  const db = dependencies.db ?? getPrisma();
  await db.$executeRaw`INSERT INTO outbox(event_id,channel,destination,payload)
    SELECT n.event_id,'FCM',t.id::text,jsonb_build_object('notificationId',n.id)
    FROM notifications n JOIN push_tokens t ON t.owner_id=n.owner_id
    JOIN sessions s ON s.user_id=t.owner_id AND s.family_id=t.session_family_id
      AND s.revoked_at IS NULL AND s.consumed_at IS NULL AND s.expires_at>clock_timestamp()
    WHERE n.created_at>clock_timestamp()-interval '24 hours' AND n.read_at IS NULL
    ON CONFLICT(event_id,channel,destination) DO NOTHING`;
  const rows = await db.outbox.findMany({ where: { channel: 'FCM', sent_at: null, attempts: { lt: 8 }, next_attempt_at: { lte: new Date() } }, orderBy: { id: 'asc' }, take: 50 });
  for (const row of rows) {
    // Atomic lease prevents multiple backend processes from sending the same job concurrently.
    const lease = await db.outbox.updateMany({ where: { id: row.id, sent_at: null, OR: [{ lease_until: null }, { lease_until: { lt: new Date() } }] }, data: { lease_until: new Date(Date.now() + 120_000), attempts: { increment: 1 } } });
    if (!lease.count) continue;
    try {
      const device = await db.pushToken.findUnique({ where: { id: row.destination }, include: { owner: true } });
      const payload = row.payload as { notificationId: string };
      const notification = await db.notification.findUnique({ where: { id: payload.notificationId }, include: { event: { select: { timestamp: true, to_state: true, from_state: true } } } });
      let eligible = !!device && !!notification && !isDisposableEmail(device.owner.email) && device.owner_id === notification.owner_id && operationalEligibility({ role: device.owner.role, approval: device.owner.approval, verified: !!device.owner.verified_at });
      if (eligible && device) eligible = !!device.session_family_id && !!await db.session.findFirst({ where: { user_id: device.owner_id, family_id: device.session_family_id, revoked_at: null, consumed_at: null, expires_at: { gt: new Date() } }, select: { id: true } });
      if (eligible && notification && device) {
        if (notification.kind === 'DONATION_AVAILABLE') {
          const matches = await db.$queryRaw<{ id: string }[]>`SELECT d.id FROM donations d JOIN profiles p ON p.user_id=${device.owner_id}::uuid
            JOIN users u ON u.id=d.donor_id
            WHERE d.id=${notification.resource_id}::uuid AND d.status='AVAILABLE' AND d.use_by>clock_timestamp()
            AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
            AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))`;
          eligible = matches.length > 0;
        } else if (notification.kind === 'FOOD_REQUIREMENT_AVAILABLE') {
          const matches = await db.$queryRaw<{ id: string }[]>`SELECT r.id FROM food_requirements r
            JOIN profiles p ON p.user_id=${device.owner_id}::uuid JOIN users recipient ON recipient.id=r.orphanage_id
            WHERE r.id=${notification.resource_id}::uuid AND r.status='PENDING' AND r.required_by>clock_timestamp()
              AND recipient.role='ORPHANAGE' AND (recipient.approval='APPROVED' OR (recipient.approval='PENDING' AND recipient.verified_at IS NOT NULL))
              AND ST_DWithin(p.service_point,r.location,${env.MATCH_RADIUS_M})`;
          eligible = device.owner.role === 'DONOR' && matches.length > 0;
        } else if (notification.kind.startsWith('FOOD_REQUIREMENT_')) {
          // These durable inbox entries were written for the participants in the
          // same transaction as the transition, including former donors on recovery.
          eligible = ['DONOR', 'ORPHANAGE'].includes(device.owner.role);
        } else if (notification.kind !== 'DONATION_RESERVED') {
          const delivery = await db.delivery.findUnique({ where: { id: notification.resource_id }, include: { donation: true, request: true } });
          if (notification.kind === 'DELIVERY_AVAILABLE') {
            const matches = delivery && await db.$queryRaw<{ id: string }[]>`SELECT j.id FROM deliveries j JOIN donations d ON d.id=j.donation_id
              JOIN profiles p ON p.user_id=${device.owner_id}::uuid JOIN food_requests r ON r.id=j.request_id
              JOIN users donor ON donor.id=d.donor_id JOIN users recipient ON recipient.id=j.orphanage_id
              WHERE j.id=${delivery.id}::uuid AND j.status='AWAITING_CLAIM' AND j.volunteer_id IS NULL AND p.available
              AND d.status='RESERVED' AND r.status='ACCEPTED' AND d.use_by>clock_timestamp()
              AND (donor.approval='APPROVED' OR (donor.approval='PENDING' AND donor.verified_at IS NOT NULL))
              AND (recipient.approval='APPROVED' OR (recipient.approval='PENDING' AND recipient.verified_at IS NOT NULL))
              AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
              AND NOT EXISTS (SELECT 1 FROM deliveries busy WHERE busy.volunteer_id=p.user_id AND busy.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))`;
            eligible = device.owner.role === 'VOLUNTEER' && !!matches?.length;
          } else eligible = !!delivery && [delivery.donation.donor_id, delivery.orphanage_id, delivery.volunteer_id].includes(device.owner_id);
        }
      }
      if (eligible && device && notification) {
        const send = dependencies.send ?? ((message: TokenMessage) => getMessaging(getApps()[0] ?? initializeApp({ credential: applicationDefault() })).send(message));
        const critical = notification.event.to_state === 'HOLD' && notification.event.from_state !== 'HOLD';
        await send({ token: revealToken(device.protected_token, env.JWT_SECRET),
          data: { eventId: notification.event_id, notificationId: notification.id, ownerId: notification.owner_id,
            createdAt: notification.event.timestamp.toISOString(), severity: critical ? 'CRITICAL' : 'NORMAL',
            path: notificationPath(notification.kind, notification.resource_id, device.owner.role) },
          // Keep data-only messages: the worker owns display and sound preference handling.
          webpush: { headers: { TTL: '3600', Urgency: critical ? 'high' : 'normal' } } });
      }
      await db.outbox.update({ where: { id: row.id }, data: { sent_at: new Date(), lease_until: null, last_error: null } });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
        await db.pushToken.deleteMany({ where: { id: row.destination } });
        await db.outbox.update({ where: { id: row.id }, data: { sent_at: new Date(), lease_until: null } });
      } else await db.outbox.update({ where: { id: row.id }, data: { lease_until: null, next_attempt_at: new Date(Date.now() + Math.min(3600, 2 ** (row.attempts + 1) * 15) * 1000), last_error: 'PUSH_SEND_FAILED' } });
    }
  }
}
export function startPush(onError: () => void) {
  if (!env.FCM_ENABLED) return async () => {};
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => { pending ??= dispatchPush().catch(onError).finally(() => { pending = undefined; }); }, 5000);
  timer.unref();
  return async () => { clearInterval(timer); await pending; };
}
