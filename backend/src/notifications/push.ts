import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type AndroidConfig, type TokenMessage } from 'firebase-admin/messaging';
import { env } from '../config/env.js';
import { getPrisma } from '../database/client.js';
import { operationalEligibility } from '../auth/eligibility.js';
import { notificationPath, revealToken } from './push-security.js';
import { isDisposableEmail } from '../auth/email-policy.js';
import { workflowEvents } from '../donations/repository.js';
import { notificationContent, type NotificationContext } from './content.js';
import { pushContexts } from './context.js';

export function androidPushConfig(data: Record<string, string>): AndroidConfig {
  // Expo auto-presents flat title/message fields in the background. An Android
  // JSON envelope leaves display, sound and deduplication to the registered task.
  return { priority: 'high', ttl: 3600000, data: { body: JSON.stringify(data) } };
}

export function requirementPushMessage(kind: string, role: string) {
  if (kind === 'FOOD_REQUIREMENT_ACCEPTED' && role === 'ORPHANAGE') return 'Your food request has been accepted.';
  if (kind === 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU' && role === 'DONOR') return 'You have successfully accepted the food request.';
  if (kind === 'FOOD_REQUIREMENT_UNAVAILABLE' && role === 'DONOR') return 'This food request is no longer available.';
  if (kind === 'DELIVERY_RECEIPT_CONFIRMED' && ['DONOR', 'VOLUNTEER'].includes(role)) return 'The orphanage has confirmed receipt of the delivery.';
  return undefined;
}

export function pushCopy(kind: string, role: string, state: string | null, actorName?: string | null) {
  const shared = notificationContent(kind, role, { state, actorName });
  if (shared) return { title: shared.title, body: shared.description };
  const message = requirementPushMessage(kind, role);
  if (message) return { title: 'FoodGuard', body: message };
  if (kind === 'FOOD_REQUIREMENT_URGENT' && role === 'DONOR') return { title: 'Urgent food request nearby', body: 'An orphanage needs food. Open the request for details.' };
  if (kind === 'FOOD_REQUIREMENT_AVAILABLE' && role === 'DONOR') return { title: 'A nearby orphanage needs food', body: 'Open the request to see what is needed.' };
  if (kind === 'DELIVERY_AVAILABLE' && role === 'VOLUNTEER') return { title: 'A delivery needs your help', body: 'A nearby delivery is available to view.' };
  if (kind === 'delivery-updated') {
    if (state === 'ASSIGNED') return { title: 'A volunteer accepted the delivery', body: 'Open the delivery to see its progress.' };
    if (state === 'HEADING_TO_PICKUP') {
      if (role === 'VOLUNTEER') return { title: 'Head to the pickup location', body: 'Open the delivery for pickup details.' };
      if (role === 'ORPHANAGE') return { title: actorName ? `Volunteer ${actorName} is collecting your food` : 'Your food is being collected', body: 'The volunteer is on the way to collect the food.' };
      return { title: actorName ? `Volunteer ${actorName} is heading to your pickup location` : 'Your volunteer is heading to pickup', body: 'The volunteer is on the way to collect the food.' };
    }
    if (state === 'PICKED_UP') return { title: 'The food has been picked up', body: 'The volunteer has collected the food.' };
    if (state === 'IN_TRANSIT') return { title: 'Your food is on its way!', body: 'The delivery is on its way to the orphanage.' };
  }
  return undefined;
}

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
  const contextIds = rows.map(row => row.id).filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
  const contexts = await pushContexts(db, contextIds);
  for (const row of rows) {
    // Atomic lease prevents multiple backend processes from sending the same job concurrently.
    const lease = await db.outbox.updateMany({ where: { id: row.id, sent_at: null, OR: [{ lease_until: null }, { lease_until: { lt: new Date() } }] }, data: { lease_until: new Date(Date.now() + 120_000), attempts: { increment: 1 } } });
    if (!lease.count) continue;
    try {
      const device = await db.pushToken.findUnique({ where: { id: row.destination }, include: { owner: true } });
      const payload = row.payload as { notificationId: string };
      const notification = await db.notification.findUnique({ where: { id: payload.notificationId }, include: { event: { select: { timestamp: true, to_state: true, from_state: true, actor_id: true, actor: { select: { profile: { select: { display_name: true } } } } } } } });
      let permittedActorName: string | undefined;
      let context: NotificationContext = contexts.get(row.id) ?? {};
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
        } else if (['FOOD_REQUIREMENT_AVAILABLE', 'FOOD_REQUIREMENT_URGENT'].includes(notification.kind)) {
          const matches = await db.$queryRaw<Array<{ id: string; category: string; quantity: string; unit: string; deadline: Date; distance: number; organization: string }>>`SELECT r.id,r.category::text,r.quantity::text,r.unit::text,r.required_by AS deadline,round(ST_Distance(p.service_point,r.location))::float8 AS distance,organization.display_name AS organization FROM food_requirements r
            JOIN profiles p ON p.user_id=${device.owner_id}::uuid JOIN users recipient ON recipient.id=r.orphanage_id JOIN profiles organization ON organization.user_id=recipient.id
            WHERE r.id=${notification.resource_id}::uuid AND r.status='PENDING' AND r.required_by>clock_timestamp()
              AND recipient.role='ORPHANAGE' AND (recipient.approval='APPROVED' OR (recipient.approval='PENDING' AND recipient.verified_at IS NOT NULL))
              AND ST_DWithin(p.service_point,r.location,${env.MATCH_RADIUS_M})`;
          eligible = device.owner.role === 'DONOR' && matches.length > 0;
          if (eligible && matches[0]) context = { ...context, category: matches[0].category, quantity: matches[0].quantity, unit: matches[0].unit, deadline: matches[0].deadline?.toISOString(), distanceM: matches[0].distance, organizationName: matches[0].organization };
        } else if (['FOOD_REQUIREMENT_ACCEPTED', 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU', 'FOOD_REQUIREMENT_UNAVAILABLE'].includes(notification.kind)) {
          const roleAllowed = !!requirementPushMessage(notification.kind, device.owner.role);
          const matches = roleAllowed && await db.$queryRaw<{ id: string; donor_id: string | null }[]>`SELECT r.id,r.donor_id FROM food_requirements r
            WHERE r.id=${notification.resource_id}::uuid AND (
              (${notification.kind}='FOOD_REQUIREMENT_ACCEPTED' AND r.orphanage_id=${device.owner_id}::uuid)
              OR (${notification.kind}='FOOD_REQUIREMENT_ACCEPTED_BY_YOU' AND r.donor_id=${device.owner_id}::uuid)
              OR (${notification.kind}='FOOD_REQUIREMENT_UNAVAILABLE' AND r.donor_id IS NOT NULL AND r.donor_id<>${device.owner_id}::uuid
                AND EXISTS (SELECT 1 FROM notifications prior WHERE prior.owner_id=${device.owner_id}::uuid AND prior.resource_id=r.id
                  AND prior.kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT'))))`;
          eligible = !!matches && matches.length > 0;
          if (eligible && matches && notification.kind === 'FOOD_REQUIREMENT_ACCEPTED' && device.owner.role === 'ORPHANAGE' && notification.event.actor_id && notification.event.actor_id === matches[0]?.donor_id) permittedActorName = notification.event.actor?.profile?.display_name;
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
          } else if (notification.kind === 'DELIVERY_RECEIPT_CONFIRMED') {
            eligible = !!delivery && ((device.owner.role === 'DONOR' && delivery.donation.donor_id === device.owner_id)
              || (device.owner.role === 'VOLUNTEER' && delivery.volunteer_id === device.owner_id));
          } else eligible = !!delivery && ((device.owner.role === 'DONOR' && delivery.donation.donor_id === device.owner_id)
            || (device.owner.role === 'ORPHANAGE' && delivery.orphanage_id === device.owner_id)
            || (device.owner.role === 'VOLUNTEER' && delivery.volunteer_id === device.owner_id));
          if (eligible && delivery?.donation) context = { ...context, category: delivery.donation.category, quantity: delivery.donation.quantity?.toString(), unit: delivery.donation.unit };
          if (eligible && notification.kind === 'delivery-updated' && delivery?.volunteer_id === notification.event.actor_id && ['DONOR', 'ORPHANAGE'].includes(device.owner.role)) permittedActorName = notification.event.actor?.profile?.display_name;
        }
      }
      if (eligible && device && notification) {
        const send = dependencies.send ?? ((message: TokenMessage) => getMessaging(getApps()[0] ?? initializeApp({ credential: applicationDefault() })).send(message));
        const critical = notification.event.to_state === 'HOLD' && notification.event.from_state !== 'HOLD';
        const generated = notificationContent(notification.kind, device.owner.role, { ...context, state: notification.event.to_state, actorName: permittedActorName });
        const copy = generated ? { title: generated.title, body: generated.description } : pushCopy(notification.kind, device.owner.role, notification.event.to_state, permittedActorName);
        const data = { eventId: notification.event_id, notificationId: notification.id, ownerId: notification.owner_id,
            createdAt: notification.event.timestamp.toISOString(), severity: critical ? 'CRITICAL' : 'NORMAL',
            path: notificationPath(notification.kind, notification.resource_id, device.owner.role),
            ...(copy ?? {}) };
        await send({ token: revealToken(device.protected_token, env.JWT_SECRET), data,
          // Keep data-only messages: the worker owns display and sound preference handling.
          android: androidPushConfig(data),
          webpush: { headers: { TTL: '3600', Urgency: critical || notification.kind === 'FOOD_REQUIREMENT_URGENT' ? 'high' : 'normal' } } });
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
export function startPush(onError: () => void, dispatch = dispatchPush) {
  if (!env.FCM_ENABLED) return async () => {};
  let pending: Promise<void> | undefined;
  let requested = false;
  let stopped = false;
  const wake = () => {
    requested = true;
    if (pending || stopped) return;
    pending = (async () => { while (requested && !stopped) { requested = false; await dispatch(); } })()
      .catch(onError).finally(() => { pending = undefined; if (requested && !stopped) wake(); });
  };
  workflowEvents.on('requirement-committed', wake);
  const timer = setInterval(wake, 5000);
  timer.unref();
  return async () => { stopped = true; workflowEvents.off('requirement-committed', wake); clearInterval(timer); await pending; };
}
