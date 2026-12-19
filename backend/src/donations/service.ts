import { AuthError } from '../auth/service.js';
import { createHash } from 'node:crypto';
import type { Principal } from '../auth/middleware.js';
import { Prisma } from '../generated/prisma/client.js';
import { geographyPoint } from '../database/geography.js';
import { markWorkflowChange, insertDonation, lockDonation, readDonation, donationDto, donationPage, historyPage, lockedIdentity, transaction, type Tx } from './repository.js';
import { decodeCursor, type DonationInput, type DonationUpdate, type ListInput } from './schemas.js';
import { operationalEligibility } from '../auth/eligibility.js';
import { notifyAvailableFood } from '../notifications/matching.js';

export async function eligibleDonor(tx: Tx, principal: Principal) {
  return eligibleActor(tx, principal, ['DONOR']);
}
export async function eligibleActor(tx: Tx, principal: Principal, roles: Principal['role'][]) {
  // Keep approval stable through commit, including a concurrent administrator suspension.
  const { user, session } = await lockedIdentity(tx, principal.id, principal.sessionId);
  if (!user || user.role !== principal.role || !roles.includes(principal.role) || !operationalEligibility({ approval: user.approval, role: user.role, verified: !!user.verified_at }))
    throw new AuthError(403, 'FORBIDDEN', 'Account is not eligible.');
  if (!session || session.user_id !== principal.id || session.revoked_at || session.consumed_at || session.expires_at <= new Date())
    throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
}
export function validateFood(input: Pick<DonationInput, 'quantity' | 'unit' | 'preparedAt' | 'useBy'> & { category?: string }, now = new Date()) {
  if (input.unit === 'SERVING' && !Number.isInteger(Number(input.quantity)))
    throw new AuthError(400, 'VALIDATION_ERROR', 'Servings must be whole numbers.');
  const prepared = new Date(input.preparedAt); const expiry = new Date(input.useBy);
  if (!Number.isFinite(+prepared) || !Number.isFinite(+expiry) || prepared > now || expiry <= prepared)
    throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid preparation or use-by time.');
  if (expiry <= now) throw new AuthError(409, 'EXPIRED', 'Declared use-by time has passed.');
  // IFSA/FSSAI cooked-food guidance lists 12–24h refrigerated. This is an
  // absolute ceiling, never a guarantee of safety or proof of refrigeration.
  // https://sharefood.eatrightindia.gov.in/guidance-for-fresh-cooked-food.html
  if (['COOKED', 'PREPARED_MEALS'].includes(input.category ?? '') && +expiry - +prepared > 24 * 3600000)
    throw new AuthError(400, 'VALIDATION_ERROR', 'Cooked food use-by must be within 24 hours of preparation. Storage conditions may require a much shorter interval.');
}
export function assertOwner(ownerId: string, principal: Principal) {
  if (ownerId !== principal.id) throw new AuthError(403, 'FORBIDDEN', 'Access denied.');
}
async function owned(tx: Tx, id: string, principal: Principal) {
  const donation = await lockDonation(tx, id);
  if (!donation) throw new AuthError(404, 'NOT_FOUND', 'Donation not found.');
  assertOwner(donation.donor_id, principal);
  return donation;
}
async function verifyPhoto(tx: Tx, photoId: string | null | undefined, donorId: string) {
  if (!photoId) return;
  // Same lock order as unclaimed-photo deletion; never link an asset being removed.
  await tx.$queryRaw`SELECT id FROM photos WHERE id=${photoId}::uuid FOR UPDATE`;
  const photo = await tx.photo.findUnique({ where: { id: photoId } });
  if (!photo) throw new AuthError(404, 'NOT_FOUND', 'Photo not found.');
  if (photo.donor_id !== donorId) throw new AuthError(403, 'FORBIDDEN', 'Access denied.');
}
async function event(tx: Tx, id: string, actor: string | null, from: string | null, to: string, reason: string, requestId: string) {
  markWorkflowChange(tx);
  const audit = await tx.auditLog.create({ data: { actor_id: actor, entity_type: 'DONATION', entity_id: id,
    from_state: from, to_state: to, reason, request_id: requestId } });
  await tx.outbox.create({ data: { event_id: audit.id, channel: 'SOCKET', destination: 'role:ADMIN', payload: { type: 'donation-updated' } } });
}
export function publicationDigest(input: DonationInput) {
  // Fixed field order makes property ordering irrelevant after schema validation.
  return createHash('sha256').update(JSON.stringify([
    input.category, input.description, input.quantity, input.unit, input.allergens,
    input.foodTags ?? [], input.storageHistory, input.preparedAt, input.useBy,
    input.pickupPoint.lat, input.pickupPoint.lng, input.pickupAddress, input.photoId ?? null,
  ])).digest('hex');
}
export async function createDonation(principal: Principal, input: DonationInput, requestId: string, key?: string) {
  return transaction(async (tx) => {
    await eligibleDonor(tx, principal);
    const lookup = key ? { actor_id: principal.id, route: '/donations', key } : undefined;
    const digest = publicationDigest(input);
    if (lookup) {
      // Serialize across processes before looking up the existing composite key.
      // The lock and every publication side effect share the same transaction.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(lookup)}, 0))::text`;
      const prior = await tx.idempotencyKey.findUnique({ where: { actor_id_route_key: lookup } });
      if (prior) {
        if (prior.request_digest !== digest)
          throw new AuthError(409, 'IDEMPOTENCY_CONFLICT', 'This publication key was already used with different food details.');
        return prior.result_body as unknown as ReturnType<typeof donationDto>;
      }
    }
    await verifyPhoto(tx, input.photoId, principal.id);
    validateFood(input);
    const donation = await insertDonation(tx, principal.id, input, requestId);
    const id = donation.id;
    await notifyAvailableFood(tx, undefined, id);
    const result = donationDto(donation, input.pickupPoint);
    if (lookup) await tx.idempotencyKey.create({ data: {
      ...lookup, request_digest: digest, result_reference: id, result_body: result,
      result_status: 201, expires_at: new Date(Date.now() + 30 * 86400000),
    } });
    return result;
  });
}
export async function closeBeforePickup(tx: Tx, donation: NonNullable<Awaited<ReturnType<typeof lockDonation>>>, principal: Principal | null,
  target: 'EXPIRED' | 'CANCELLED' | 'AVAILABLE', reason: string, requestId: string) {
  const now = new Date();
  const deliveries = await tx.delivery.findMany({ where: { donation_id: donation.id, status: { not: 'CANCELLED' } }, orderBy: { id: 'asc' } });
  for (const delivery of deliveries) {
    await tx.$queryRaw`SELECT id FROM deliveries WHERE id=${delivery.id}::uuid FOR UPDATE`;
    const current = await tx.delivery.findUniqueOrThrow({ where: { id: delivery.id } });
    if (!['AWAITING_CLAIM', 'ASSIGNED'].includes(current.status) || current.pickup_at)
      throw new AuthError(409, 'STATE_CONFLICT', 'Donation cannot be withdrawn after pickup.');
    const released = await tx.capacity.updateMany({
      where: { orphanage_id: current.orphanage_id, unit: donation.unit, reserved: { gte: donation.quantity } },
      data: { reserved: { decrement: donation.quantity } },
    });
    if (released.count !== 1) throw new AuthError(409, 'STATE_CONFLICT', 'Reservation resources are inconsistent.');
    await tx.foodRequest.update({ where: { id: current.request_id }, data: { status: 'CANCELLED' } });
    await tx.auditLog.create({ data: { actor_id: principal?.id, entity_type: 'FOOD_REQUEST', entity_id: current.request_id,
      from_state: 'ACCEPTED', to_state: 'CANCELLED', reason, request_id: requestId } });
    await tx.delivery.update({ where: { id: current.id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
    const assignments = await tx.deviceAssignment.findMany({ where: { delivery_id: current.id, end_at: null }, orderBy: { device_id: 'asc' } });
    for (const assignment of assignments) {
      await tx.$queryRaw`SELECT id FROM iot_devices WHERE id=${assignment.device_id}::uuid FOR UPDATE`;
      // Preserve PostgreSQL microseconds: a JS Date round-trip can precede start_at.
      await tx.$executeRaw`UPDATE device_assignments SET end_at=GREATEST(start_at,clock_timestamp())
        WHERE id=${assignment.id}::uuid AND end_at IS NULL`;
    }
    await tx.receiptChallenge.updateMany({ where: { delivery_id: current.id, used_at: null, invalidated_at: null }, data: { invalidated_at: now } });
    const audit = await tx.auditLog.create({ data: { actor_id: principal?.id, entity_type: 'DELIVERY', entity_id: current.id,
      from_state: current.status, to_state: 'CANCELLED', reason, request_id: requestId } });
    await tx.outbox.create({ data: { event_id: audit.id, channel: 'SOCKET', destination: 'delivery:' + current.id,
      payload: { type: 'delivery-updated', deliveryId: current.id, status: 'CANCELLED', version: current.version + 1 } } });
    for (const ownerId of new Set([donation.donor_id, current.orphanage_id, current.volunteer_id].filter((id): id is string => !!id))) {
      const kind = target === 'AVAILABLE' ? 'RESERVATION_CANCELLED' : 'DONATION_' + target;
      await tx.notification.create({ data: { owner_id: ownerId, event_id: audit.id, kind, resource_id: current.id } });
    }
  }
  const [updated] = await tx.$queryRaw<Array<{ status: 'EXPIRED' | 'CANCELLED' | 'AVAILABLE' }>>`UPDATE donations
    SET status=CASE WHEN use_by<=clock_timestamp() THEN 'EXPIRED'::"DonationStatus" ELSE ${target}::"DonationStatus" END,
        version=version+1 WHERE id=${donation.id}::uuid RETURNING status`;
  const finalTarget = updated!.status;
  await event(tx, donation.id, principal?.id ?? null, donation.status, finalTarget, reason, requestId);
  return finalTarget;
}
export async function updateDonation(principal: Principal, id: string, input: DonationUpdate, requestId: string) {
  const result = await transaction(async (tx) => {
    await eligibleDonor(tx, principal);
    const donation = await owned(tx, id, principal);
    if (['AVAILABLE', 'RESERVED'].includes(donation.status) && donation.use_by <= new Date()) {
      await closeBeforePickup(tx, donation, principal, 'EXPIRED', 'Declared use-by time reached.', requestId);
      return null;
    }
    if (donation.status !== 'AVAILABLE') throw new AuthError(409, 'STATE_CONFLICT', 'Only available donations may be edited.');
    if (donation.version !== input.expectedVersion) throw new AuthError(409, 'VERSION_CONFLICT', 'Donation has changed.');
    await verifyPhoto(tx, input.photoId, principal.id);
    validateFood({ category: input.category ?? donation.category, quantity: input.quantity ?? donation.quantity.toString(), unit: input.unit ?? donation.unit,
      preparedAt: input.preparedAt ?? donation.prepared_at.toISOString(), useBy: input.useBy ?? donation.use_by.toISOString() });
    // Explicit field projection prevents status, ownership and quantity allocation mass assignment.
    await tx.donation.update({ where: { id }, data: {
      category: input.category, description: input.description, quantity: input.quantity, unit: input.unit,
      allergens: input.allergens, food_tags: input.foodTags, storage_history: input.storageHistory, prepared_at: input.preparedAt ? new Date(input.preparedAt) : undefined,
      use_by: input.useBy ? new Date(input.useBy) : undefined, pickup_address: input.pickupAddress, photo_id: input.photoId,
      version: { increment: 1 },
    } });
    if (input.pickupPoint) await tx.$executeRaw(Prisma.sql`UPDATE donations SET pickup_point=${geographyPoint(input.pickupPoint)} WHERE id=${id}::uuid`);
    await event(tx, id, principal.id, 'AVAILABLE', 'AVAILABLE', 'Donation details updated.', requestId);
    await notifyAvailableFood(tx, undefined, id);
    return readDonation(tx, id);
  });
  if (!result) throw new AuthError(409, 'EXPIRED', 'Declared use-by time has passed.');
  return result;
}
export async function cancelDonation(principal: Principal, id: string, reason: string, requestId: string) {
  const result = await transaction(async (tx) => {
    await eligibleDonor(tx, principal);
    const donation = await owned(tx, id, principal);
    if (!['AVAILABLE', 'RESERVED'].includes(donation.status)) throw new AuthError(409, 'STATE_CONFLICT', 'Donation cannot be withdrawn in its current state.');
    const expired = donation.use_by <= new Date();
    const target = await closeBeforePickup(tx, donation, principal, expired ? 'EXPIRED' : 'CANCELLED', expired ? 'Declared use-by time reached.' : reason, requestId);
    return target === 'EXPIRED' ? null : readDonation(tx, id, false);
  });
  if (!result) throw new AuthError(409, 'EXPIRED', 'Declared use-by time has passed.');
  return result;
}
export async function getDonation(principal: Principal, id: string) {
  return transaction(async (tx) => {
    await eligibleDonor(tx, principal);
    const donation = await owned(tx, id, principal);
    return readDonation(tx, id, !['DISTRIBUTED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(donation.status) && donation.use_by > new Date());
  });
}
export async function listDonations(principal: Principal, query: ListInput) {
  let cursor: ReturnType<typeof decodeCursor>;
  try { cursor = decodeCursor(query.cursor); } catch { throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid cursor.'); }
  return transaction(async (tx) => {
    await eligibleDonor(tx, principal);
    const rows = await donationPage(tx, principal.id, query, cursor);
    const page = rows.slice(0, query.limit); const last = page.at(-1);
    return { data: page.map((row) => ({ ...donationDto(row), pickupAddress: row.pickup_address })),
      nextCursor: rows.length > query.limit && last ? Buffer.from(JSON.stringify({ createdAt: last.cursor_time, id: last.id })).toString('base64url') : null };
  });
}
export async function donationHistory(principal: Principal, id: string, query: ListInput) {
  let cursor: ReturnType<typeof decodeCursor>;
  try { cursor = decodeCursor(query.cursor); } catch { throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid cursor.'); }
  return transaction(async (tx) => {
    await eligibleDonor(tx, principal); await owned(tx, id, principal);
    const rows = await historyPage(tx, id, query.limit, cursor);
    const page = rows.slice(0, query.limit); const last = page.at(-1);
    return { data: page.map((row) => ({ id: row.id, fromState: row.fromState, toState: row.toState, reason: row.reason, occurredAt: row.timestamp.toISOString() })),
      nextCursor: rows.length > query.limit && last ? Buffer.from(JSON.stringify({ createdAt: last.cursor_time, id: last.id })).toString('base64url') : null };
  });
}
export async function donationSummary(principal: Principal, groupBy?: 'category') {
  return transaction(async (tx) => {
    await eligibleDonor(tx, principal);
    // Posted totals are not distribution/waste evidence. Keep both units distinct.
    if (groupBy === 'category') return tx.$queryRaw<Array<{ category: string; count: number }>>`
      SELECT category,count(*)::integer AS count FROM donations WHERE donor_id=${principal.id}::uuid GROUP BY category ORDER BY category`;
    return tx.$queryRaw<Array<{ unit: string; status: string; lots: number; quantity: string }>>`
      SELECT unit, CASE WHEN status IN ('AVAILABLE','RESERVED') AND use_by <= now() THEN 'EXPIRED' ELSE status::text END AS status,
        count(*)::integer AS lots,sum(quantity)::text AS quantity FROM donations WHERE donor_id=${principal.id}::uuid GROUP BY unit,2 ORDER BY unit,2`;
  });
}
