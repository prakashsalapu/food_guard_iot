import { createHash } from 'node:crypto';
import { AuthError } from '../auth/service.js';
import type { Principal } from '../auth/middleware.js';
import { env } from '../config/env.js';
import { eligibleActor, closeBeforePickup } from '../donations/service.js';
import { pickupLocality } from '../donations/pickup-locality.js';
import {
  markWorkflowChange, transaction,
  lockDonation,
  readDonation,
  type Tx,
} from '../donations/repository.js';
import { discover, requestPage } from './repository.js';
import {
  discoverySchema,
  empty,
  type Discovery,
  type RequestList,
} from './schemas.js';

const forbidden = () => new AuthError(403, 'FORBIDDEN', 'Access denied.');
const missing = () => new AuthError(404, 'NOT_FOUND', 'Resource not found.');
const conflict = () =>
  new AuthError(409, 'STATE_CONFLICT', 'Reservation is unavailable.');
function command<T>(
  p: Principal,
  roles: Principal['role'][],
  work: (tx: Tx) => Promise<T>,
) {
  return transaction(async (tx) => {
    await eligibleActor(tx, p, roles);
    return work(tx);
  });
}
export function nearby(p: Principal, q: Discovery) {
  return command(p, ['ORPHANAGE'], (tx) => discover(tx, p.id, q));
}
export function detail(p: Principal, id: string) {
  return command(p, ['ORPHANAGE'], async (tx) => {
    const lot = await lockDonation(tx, id);
    if (!lot) throw missing();
    const [permission] = await tx.$queryRaw<
      Array<{ precise: boolean }>
    >`SELECT EXISTS (
      SELECT 1 FROM donations d JOIN food_requests r ON r.donation_id=d.id
      WHERE d.id=${id}::uuid AND r.orphanage_id=${p.id}::uuid AND r.status='ACCEPTED'
      AND (d.status='IN_DELIVERY' OR (d.status='RESERVED' AND d.use_by>clock_timestamp()))) AS precise`;
    if (permission?.precise) return readDonation(tx, id);
    const page = await discover(tx, p.id, discoverySchema.parse({}), id);
    if (!page.data[0]) {
      const notification = await tx.notification.count({ where: { owner_id: p.id, kind: 'DONATION_AVAILABLE', resource_id: id } });
      if (!notification) throw forbidden();
      const food = await tx.donation.findUniqueOrThrow({ where: { id }, select: { id: true, category: true, description: true, quantity: true, unit: true, allergens: true, food_tags: true, storage_history: true, prepared_at: true, use_by: true, status: true, version: true, photo_id: true, pickup_address: true } });
      if (food.status === 'AVAILABLE' && food.use_by > new Date()) throw forbidden();
      const availability = food.status === 'CANCELLED' ? 'CANCELLED' : food.status === 'EXPIRED' || (food.status !== 'IN_DELIVERY' && food.use_by <= new Date()) ? 'EXPIRED' : ['RESERVED', 'IN_DELIVERY'].includes(food.status) ? 'ALREADY_RESERVED' : 'UNAVAILABLE';
      return { id: food.id, category: food.category, description: food.description, quantity: food.quantity.toString(), unit: food.unit, allergens: food.allergens, foodTags: food.food_tags, storageHistory: food.storage_history, preparedAt: food.prepared_at, useBy: food.use_by, status: food.status, version: food.version, photoId: food.photo_id, pickupLocality: pickupLocality(food.pickup_address), availability };
    }
    return page.data[0];
  });
}
const reference = (requestId: string, deliveryId: string) => ({
  requestId,
  deliveryId,
  status: 'ACCEPTED' as const,
});
export function reserve(
  p: Principal,
  id: string,
  key: string,
  body: unknown,
  trace: string,
) {
  return command(p, ['ORPHANAGE'], async (tx) => {
    // READ COMMITTED re-evaluates the predicate after a wait. Once the first
    // reservation commits, losers need no exclusive lock on the reserved row.
    const [lot] = await tx.$queryRaw<
      Array<{ donor_id: string; quantity: string; unit: 'KG' | 'SERVING' }>
    >`SELECT donor_id, quantity::text, unit FROM donations WHERE id=${id}::uuid AND status='AVAILABLE' FOR UPDATE`;
    const route = '/donations/' + id + '/requests';
    const lookup = { actor_id: p.id, route, key };
    const prior = await tx.idempotencyKey.findUnique({
      where: { actor_id_route_key: lookup },
    });
    const digest = createHash('sha256')
      .update(JSON.stringify(body) ?? '')
      .digest('hex');
    if (prior && prior.expires_at > new Date()) {
      if (prior.request_digest !== digest) throw conflict();
      const request = await tx.foodRequest.findUniqueOrThrow({
        where: { id: prior.result_reference },
        include: { delivery: true },
      });
      if (request.orphanage_id !== p.id || !request.delivery) throw forbidden();
      return reference(request.id, request.delivery.id);
    }
    empty.parse(body);
    if (!lot) {
      const existing = await tx.donation.findUnique({ where: { id }, select: { id: true, status: true, use_by: true } });
      if (!existing) throw missing();
      const own = await tx.foodRequest.findFirst({
        where: { donation_id: id, orphanage_id: p.id, status: 'ACCEPTED' },
        include: { delivery: true },
      });
      if (own?.delivery && (existing.status === 'IN_DELIVERY' || (existing.status === 'RESERVED' && existing.use_by > new Date())))
        return reference(own.id, own.delivery.id);
      const notified = await tx.notification.count({ where: { owner_id: p.id, kind: 'DONATION_AVAILABLE', resource_id: id } });
      if (notified && (existing.status === 'IN_DELIVERY' || (existing.status === 'RESERVED' && existing.use_by > new Date())))
        throw new AuthError(409, 'DONATION_ALREADY_RESERVED', 'Another organization has reserved this donation.');
      throw conflict();
    }
    const donors = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM users WHERE id=${lot.donor_id}::uuid
      AND (approval='APPROVED' OR (approval='PENDING' AND verified_at IS NOT NULL)) FOR SHARE`;
    if (!donors.length) throw conflict();
    const profile = await tx.$queryRaw<
      Array<{ near: boolean }>
    >`SELECT ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M}) AS near
      FROM profiles p JOIN donations d ON d.id=${id}::uuid WHERE p.user_id=${p.id}::uuid FOR SHARE OF p`;
    if (!profile[0]?.near) throw forbidden();
    const request = await tx.foodRequest.create({
      data: { donation_id: id, orphanage_id: p.id },
    });
    const job = await tx.delivery.create({
      data: {
        request_id: request.id,
        donation_id: id,
        orphanage_id: p.id,
        status: 'AWAITING_CLAIM',
      },
    });
    const event = await tx.auditLog.create({
      data: {
        actor_id: p.id,
        entity_type: 'DONATION',
        entity_id: id,
        from_state: 'AVAILABLE',
        to_state: 'RESERVED',
        reason: 'Full lot reserved.',
        request_id: trace,
      },
    });
    await tx.auditLog.createMany({
      data: [
        {
          actor_id: p.id,
          entity_type: 'FOOD_REQUEST',
          entity_id: request.id,
          to_state: 'ACCEPTED',
          reason: 'Full lot reserved.',
          request_id: trace,
        },
        {
          actor_id: p.id,
          entity_type: 'DELIVERY',
          entity_id: job.id,
          to_state: 'AWAITING_CLAIM',
          reason: 'Reservation created.',
          request_id: trace,
        },
      ],
    });
    markWorkflowChange(tx);
    await tx.outbox.create({ data: { event_id: event.id, channel: 'SOCKET', destination: 'delivery:' + job.id, payload: { type: 'delivery-updated', deliveryId: job.id, status: 'AWAITING_CLAIM' } } });
    await tx.notification.createMany({
      data: [p.id, lot.donor_id].map((owner_id) => ({
        owner_id,
        event_id: event.id,
        kind: 'DONATION_RESERVED',
        resource_id: id,
      })),
    });
    await tx.$executeRaw`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT p.user_id,${event.id}::uuid,'DELIVERY_AVAILABLE',${job.id}::uuid FROM profiles p
      JOIN users u ON u.id=p.user_id JOIN donations d ON d.id=${id}::uuid
      WHERE p.available AND u.role='VOLUNTEER' AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
        AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
        AND NOT EXISTS (SELECT 1 FROM deliveries busy WHERE busy.volunteer_id=p.user_id AND busy.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))
      ON CONFLICT(owner_id,event_id) DO NOTHING`;
    const saved = {
      request_digest: digest,
      result_reference: request.id,
      result_status: 201,
      expires_at: new Date(Date.now() + 86400000),
    };
    await tx.idempotencyKey.upsert({
      where: { actor_id_route_key: lookup },
      create: { ...lookup, ...saved },
      update: saved,
    });
    // Last write after all contended locks. Failure rolls back the request, job and history.
    const changed =
      await tx.$executeRaw`UPDATE donations SET status='RESERVED',version=version+1
      WHERE id=${id}::uuid AND status='AVAILABLE' AND use_by>clock_timestamp()`;
    if (!changed)
      throw new AuthError(409, 'EXPIRED', 'Declared use-by time has passed.');
    return reference(request.id, job.id);
  });
}
export function requests(p: Principal, q: RequestList, donationId?: string) {
  return command(
    p,
    donationId ? ['DONOR'] : ['ORPHANAGE', 'DONOR'],
    async (tx) => {
      if (donationId) {
        const lot = await tx.donation.findUnique({
          where: { id: donationId },
          select: { donor_id: true },
        });
        if (!lot) throw missing();
        if (lot.donor_id !== p.id) throw forbidden();
      }
      return requestPage(tx, p, q, donationId);
    },
  );
}
export function requestDetail(p: Principal, id: string, accept = false) {
  return command(
    p,
    accept ? ['ORPHANAGE'] : ['DONOR', 'ORPHANAGE'],
    async (tx) => {
      const r = await tx.foodRequest.findUnique({
        where: { id },
        include: { donation: true, delivery: true },
      });
      if (!r || !r.delivery) throw missing();
      if ((p.role === 'DONOR' ? r.donation.donor_id : r.orphanage_id) !== p.id)
        throw forbidden();
      if (accept) {
        if (r.status !== 'ACCEPTED') throw conflict();
        return reference(id, r.delivery.id);
      }
      return {
        requestId: id,
        deliveryId: r.delivery.id,
        donationId: r.donation_id,
        status: r.status,
        deliveryStatus: r.delivery.status,
        createdAt: r.created_at,
        unit: r.donation.unit,
        quantity: r.donation.quantity.toString(),
      };
    },
  );
}
export function cancel(
  p: Principal,
  deliveryId: string,
  reason: string,
  trace: string,
) {
  return command(p, ['ORPHANAGE', 'ADMIN'], async (tx) => {
    const job = await tx.delivery.findUnique({ where: { id: deliveryId } });
    if (!job) throw missing();
    if (p.role !== 'ADMIN' && job.orphanage_id !== p.id) throw forbidden();
    const lot = await lockDonation(tx, job.donation_id);
    const current = await tx.delivery.findUniqueOrThrow({
      where: { id: deliveryId },
    });
    if (
      lot?.status !== 'RESERVED' ||
      current.pickup_at ||
      !['AWAITING_CLAIM', 'ASSIGNED'].includes(current.status)
    )
      throw conflict();
    const donationStatus = await closeBeforePickup(
      tx,
      lot,
      p,
      'AVAILABLE',
      reason,
      trace,
    );
    return {
      id: deliveryId,
      requestId: job.request_id,
      donationId: lot.id,
      status: 'CANCELLED',
      version: current.version + 1,
      donationStatus,
    };
  });
}
