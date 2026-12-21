import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { authenticate, requireOperational, requireRole } from '../auth/middleware.js';
import { AuthError } from '../auth/service.js';
import { eligibleActor, validateFood, verifyPhoto, publicationDigest } from '../donations/service.js';
import { categorySchema, createSchema } from '../donations/schemas.js';
import { geographyPoint, pointSchema } from '../database/geography.js';
import { transaction, markWorkflowChange, insertDonation, type Tx } from '../donations/repository.js';
import type { Principal } from '../auth/middleware.js';
import type { DonationInput } from '../donations/schemas.js';
import { env } from '../config/env.js';
import { keySchema } from './schemas.js';

const requirementInput = z.strictObject({
  category: categorySchema,
  quantity: z.string().regex(/^\d{1,9}(\.\d{1,3})?$/).refine(value => Number(value) > 0),
  unit: z.enum(['KG', 'SERVING']),
  description: z.string().trim().max(5000).default(''),
  urgent: z.boolean().default(false),
  address: z.string().trim().min(1).max(1000),
  location: pointSchema,
  requiredBy: z.iso.datetime({ offset: true }),
}).refine(value => value.unit !== 'SERVING' || Number.isInteger(Number(value.quantity)), { message: 'Servings must be whole numbers.' });
const idSchema = z.uuid();
const requirementSort = z.enum(['latest', 'priority', 'distance', 'urgency']);
const requirementCursor = z.object({ id: idSchema, created: z.iso.datetime(), needed: z.iso.datetime(), urgent: z.boolean(), distance: z.number().int().nonnegative().nullable(), sort: requirementSort });
type RequirementCursor = z.infer<typeof requirementCursor>;
function decodeRequirementCursor(value?: string): RequirementCursor | undefined {
  if (!value) return undefined;
  try { return requirementCursor.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))); }
  catch { throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid request cursor.'); }
}
type RequirementRow = { id: string; urgent: boolean; distanceM: number | null; cursorCreated: string; cursorNeeded: string; [key: string]: unknown };
const conflict = () => new AuthError(409, 'STATE_CONFLICT', 'This request is no longer available.');
export const requirementRouter = Router();
requirementRouter.use(authenticate, requireOperational);

requirementRouter.get('/', requireRole('ORPHANAGE', 'DONOR'), async (req, res) => {
  const p = res.locals.principal!;
  const query = z.strictObject({ id: idSchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().max(1000).optional(),
    search: z.string().trim().max(200).optional(), status: z.enum(['PENDING', 'ACCEPTED', 'IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'EXPIRED']).optional(), sort: requirementSort.optional(), summary: z.enum(['true']).optional() }).parse(req.query);
  const sort = query.sort ?? (p.role === 'DONOR' ? 'priority' : 'latest');
  const cursor = decodeRequirementCursor(query.cursor);
  if (cursor && cursor.sort !== sort) throw new AuthError(400, 'VALIDATION_ERROR', 'Cursor does not match the sort order.');
  const cursorFilter = !cursor ? Prisma.empty : sort === 'latest' ? Prisma.sql`AND (created_at,id)<(${cursor.created}::timestamptz,${cursor.id}::uuid)`
    : sort === 'urgency' ? Prisma.sql`AND (required_by,id)>(${cursor.needed}::timestamptz,${cursor.id}::uuid)`
    : sort === 'distance' ? Prisma.sql`AND (COALESCE("distanceM",2147483647),id)>(${cursor.distance ?? 2147483647},${cursor.id}::uuid)`
    : Prisma.sql`AND (CASE WHEN urgent THEN 0 ELSE 1 END,required_by,COALESCE("distanceM",2147483647),id)>(${cursor.urgent ? 0 : 1},${cursor.needed}::timestamptz,${cursor.distance ?? 2147483647},${cursor.id}::uuid)`;
  const order = sort === 'latest' ? Prisma.sql`created_at DESC,id DESC` : sort === 'urgency' ? Prisma.sql`required_by ASC,id ASC`
    : sort === 'distance' ? Prisma.sql`COALESCE("distanceM",2147483647) ASC,id ASC`
    : Prisma.sql`CASE WHEN urgent THEN 0 ELSE 1 END ASC,required_by ASC,COALESCE("distanceM",2147483647) ASC,id ASC`;
  const result = await transaction(async tx => {
    await eligibleActor(tx, p, ['ORPHANAGE', 'DONOR']);
    const data = await tx.$queryRaw<RequirementRow[]>(Prisma.sql`WITH records AS (SELECT r.id, r.category, r.quantity::text AS quantity, r.unit, r.description, r.urgent, r.created_at, r.required_by,
      r.required_by AS "requiredBy", r.created_at AS "createdAt", r.updated_at AS "updatedAt",
      to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorCreated",
      to_char(r.required_by AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorNeeded",
      CASE WHEN r.status='PENDING' AND r.required_by<=clock_timestamp() THEN 'EXPIRED' ELSE r.status::text END AS status,
      r.reservation_id AS "reservationId", COALESCE(r.donor_id=${p.id}::uuid,false) AS "isMine", recipient.display_name AS "orphanageName",
      ${p.role === 'ORPHANAGE' ? Prisma.sql`donor.display_name` : Prisma.sql`NULL::text`} AS "donorName",
      ${p.role === 'ORPHANAGE' ? Prisma.sql`r.address` : Prisma.sql`CASE WHEN r.donor_id=${p.id}::uuid THEN r.address END`} AS address,
      ${p.role === 'ORPHANAGE' ? Prisma.sql`ST_Y(r.location::geometry)` : Prisma.sql`CASE WHEN r.donor_id=${p.id}::uuid THEN ST_Y(r.location::geometry) END`} AS lat,
      ${p.role === 'ORPHANAGE' ? Prisma.sql`ST_X(r.location::geometry)` : Prisma.sql`CASE WHEN r.donor_id=${p.id}::uuid THEN ST_X(r.location::geometry) END`} AS lng,
      ${p.role === 'DONOR' ? Prisma.sql`(round(ST_Distance(viewer.service_point,r.location)/100)*100)::int` : Prisma.sql`NULL::integer`} AS "distanceM"
      FROM food_requirements r JOIN profiles recipient ON recipient.user_id=r.orphanage_id JOIN users owner ON owner.id=r.orphanage_id
      JOIN profiles viewer ON viewer.user_id=${p.id}::uuid
      LEFT JOIN profiles donor ON donor.user_id=r.donor_id
      WHERE ${p.role === 'ORPHANAGE' ? Prisma.sql`r.orphanage_id=${p.id}::uuid` : Prisma.sql`(r.donor_id=${p.id}::uuid OR (r.status='PENDING' AND r.required_by>clock_timestamp() AND owner.role='ORPHANAGE' AND (owner.approval='APPROVED' OR (owner.approval='PENDING' AND owner.verified_at IS NOT NULL)) AND ST_DWithin(viewer.service_point,r.location,${env.MATCH_RADIUS_M})) OR (r.status<>'PENDING' AND EXISTS (SELECT 1 FROM notifications n WHERE n.owner_id=${p.id}::uuid AND n.resource_id=r.id AND left(n.kind,17)='FOOD_REQUIREMENT_')))`}
      ${query.id ? Prisma.sql`AND r.id=${query.id}::uuid` : Prisma.empty}
      ${query.search ? Prisma.sql`AND (strpos(lower(r.description),lower(${query.search}))>0 OR strpos(replace(lower(r.category::text),'_',' '),lower(${query.search}))>0 OR strpos(lower(recipient.display_name),lower(${query.search}))>0)` : Prisma.empty}
      ${query.status ? Prisma.sql`AND (CASE WHEN r.status='PENDING' AND r.required_by<=clock_timestamp() THEN 'EXPIRED' ELSE r.status::text END)=${query.status}` : Prisma.empty})
      SELECT * FROM records WHERE true ${cursorFilter} ORDER BY ${order} LIMIT ${query.limit + 1}`);
    const summary = query.summary === 'true' && p.role === 'ORPHANAGE' ? await tx.$queryRaw<Array<{ active: bigint }>>`SELECT count(*)::bigint AS active FROM food_requirements WHERE orphanage_id=${p.id}::uuid AND (status IN ('ACCEPTED','IN_PROGRESS') OR (status='PENDING' AND required_by>clock_timestamp()))` : [];
    return { data, activeCount: summary.length ? Number(summary[0]!.active) : undefined };
  });
  const data = result.data.slice(0, query.limit);
  const last = data.at(-1);
  const nextCursor = result.data.length > query.limit && last ? Buffer.from(JSON.stringify({ id: last.id, created: last.cursorCreated, needed: last.cursorNeeded, urgent: last.urgent, distance: last.distanceM, sort })).toString('base64url') : null;
  res.json({ data, nextCursor, ...(result.activeCount === undefined ? {} : { activeCount: result.activeCount }) });
});

requirementRouter.post('/', requireRole('ORPHANAGE'), async (req, res) => {
  const input = requirementInput.parse(req.body);
  if (Date.parse(input.requiredBy) <= Date.now()) throw new AuthError(400, 'VALIDATION_ERROR', 'Needed-by time must be in the future.');
  const p = res.locals.principal!;
  const id = await transaction(async tx => {
    await eligibleActor(tx, p, ['ORPHANAGE']);
    const [row] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`INSERT INTO food_requirements(orphanage_id,category,quantity,unit,description,urgent,location,address,required_by)
      VALUES (${p.id}::uuid,${input.category}::"Category",${input.quantity}::numeric,${input.unit}::"Unit",${input.description},${input.urgent},${geographyPoint(input.location)},${input.address},${new Date(input.requiredBy)}) RETURNING id`);
    const event = await tx.auditLog.create({ data: { actor_id: p.id, entity_type: 'FOOD_REQUIREMENT', entity_id: row!.id, to_state: 'PENDING', reason: 'Food requirement published.', request_id: res.locals.requestId! } });
    await tx.$executeRaw(Prisma.sql`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT u.id,${event.id}::uuid,${input.urgent ? 'FOOD_REQUIREMENT_URGENT' : 'FOOD_REQUIREMENT_AVAILABLE'},${row!.id}::uuid FROM users u JOIN profiles profile ON profile.user_id=u.id
      JOIN food_requirements r ON r.id=${row!.id}::uuid
      WHERE u.role='DONOR' AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
        AND ST_DWithin(profile.service_point,r.location,${env.MATCH_RADIUS_M}) ON CONFLICT(owner_id,event_id) DO NOTHING`);
    markWorkflowChange(tx, true);
    return row!.id;
  });
  res.status(201).json({ data: { id } });
});

requirementRouter.patch('/:id', requireRole('ORPHANAGE'), async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const input = requirementInput.parse(req.body);
  if (Date.parse(input.requiredBy) <= Date.now()) throw new AuthError(400, 'VALIDATION_ERROR', 'Needed-by time must be in the future.');
  const p = res.locals.principal!;
  await transaction(async tx => {
    await eligibleActor(tx, p, ['ORPHANAGE']);
    const count = await tx.$executeRaw(Prisma.sql`UPDATE food_requirements SET category=${input.category}::"Category", quantity=${input.quantity}::numeric,
      unit=${input.unit}::"Unit",description=${input.description},urgent=${input.urgent},address=${input.address},location=${geographyPoint(input.location)},
      required_by=${new Date(input.requiredBy)},updated_at=clock_timestamp()
      WHERE id=${id}::uuid AND orphanage_id=${p.id}::uuid AND status='PENDING' AND required_by>clock_timestamp()`);
    if (!count) throw conflict();
    const event = await tx.auditLog.create({ data: { actor_id: p.id, entity_type: 'FOOD_REQUIREMENT', entity_id: id,
      from_state: 'PENDING', to_state: 'PENDING', reason: 'Food requirement updated.', request_id: res.locals.requestId! } });
    await tx.$executeRaw(Prisma.sql`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT recipients.owner_id,${event.id}::uuid,CASE WHEN ${input.urgent} AND u.role='DONOR'
          AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
          AND ST_DWithin(profile.service_point,r.location,${env.MATCH_RADIUS_M})
          THEN 'FOOD_REQUIREMENT_URGENT' ELSE 'FOOD_REQUIREMENT_UPDATED' END,${id}::uuid FROM (
        SELECT ${p.id}::uuid AS owner_id
        UNION SELECT n.owner_id FROM notifications n WHERE n.resource_id=${id}::uuid AND n.kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT')
        UNION SELECT u.id FROM food_requirements r JOIN profiles profile ON ST_DWithin(profile.service_point,r.location,${env.MATCH_RADIUS_M})
          JOIN users u ON u.id=profile.user_id WHERE r.id=${id}::uuid AND u.role='DONOR'
            AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
      ) recipients JOIN users u ON u.id=recipients.owner_id JOIN food_requirements r ON r.id=${id}::uuid
        LEFT JOIN profiles profile ON profile.user_id=u.id ON CONFLICT(owner_id,event_id) DO NOTHING`);
    markWorkflowChange(tx, true);
  });
  res.status(204).end();
});

export async function cancelPendingRequirement(tx: Tx, p: Principal, id: string, trace: string) {
    await eligibleActor(tx, p, ['ORPHANAGE']);
    const rows = await tx.$queryRaw<Array<{ id: string }>>`UPDATE food_requirements SET status='CANCELLED', updated_at=clock_timestamp()
      WHERE id=${id}::uuid AND orphanage_id=${p.id}::uuid AND status='PENDING' AND required_by>clock_timestamp() RETURNING id`;
    if (!rows.length) throw conflict();
    const event = await tx.auditLog.create({ data: { actor_id: p.id, entity_type: 'FOOD_REQUIREMENT', entity_id: id,
      from_state: 'PENDING', to_state: 'CANCELLED', reason: 'Cancelled by the orphanage.', request_id: trace } });
    await tx.$executeRaw`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT owner_id,${event.id}::uuid,'FOOD_REQUIREMENT_CANCELLED',${id}::uuid FROM (
        SELECT ${p.id}::uuid AS owner_id UNION SELECT owner_id FROM notifications
          WHERE resource_id=${id}::uuid AND kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT')
      ) recipients ON CONFLICT(owner_id,event_id) DO NOTHING`;
    markWorkflowChange(tx, true);
}
requirementRouter.post('/:id/cancel', requireRole('ORPHANAGE'), async (req, res) => {
  const id = idSchema.parse(req.params.id);
  z.strictObject({}).parse(req.body);
  const p = res.locals.principal!;
  await transaction(tx => cancelPendingRequirement(tx, p, id, res.locals.requestId!));
  res.status(204).end();
});

export async function fulfilRequirementInTransaction(tx: Tx, p: Principal, id: string, input: DonationInput, trace: string) {
    await eligibleActor(tx, p, ['DONOR']);
    const [requirement] = await tx.$queryRaw<Array<{ orphanage_id: string; category: string; unit: string; quantity: string; near: boolean }>>(Prisma.sql`
      SELECT r.orphanage_id,r.category::text,r.unit::text,r.quantity::text,
        ST_DWithin(r.location,p.service_point,${env.MATCH_RADIUS_M}) AS near
      FROM food_requirements r JOIN profiles p ON p.user_id=${p.id}::uuid
      JOIN users u ON u.id=r.orphanage_id
      WHERE r.id=${id}::uuid AND r.status='PENDING' AND r.donor_id IS NULL AND r.reservation_id IS NULL AND r.required_by>clock_timestamp()
        AND u.role='ORPHANAGE' AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL)) FOR UPDATE OF r FOR SHARE OF u`);
    if (!requirement || !requirement.near) throw conflict();
    if (input.category !== requirement.category || input.unit !== requirement.unit || !new Prisma.Decimal(input.quantity).equals(requirement.quantity))
      throw new AuthError(400, 'VALIDATION_ERROR', 'The donation must match the requested category, unit and quantity.');
    validateFood(input);
    await verifyPhoto(tx, input.photoId, p.id);
    const donation = await insertDonation(tx, p.id, input, trace);
    const reservation = await tx.foodRequest.create({ data: { donation_id: donation.id, orphanage_id: requirement.orphanage_id } });
    const delivery = await tx.delivery.create({ data: { request_id: reservation.id, donation_id: donation.id, orphanage_id: requirement.orphanage_id } });
    const snapshot = await tx.$executeRaw`UPDATE deliveries d SET destination_point=r.location,destination_address=r.address
      FROM food_requirements r WHERE d.id=${delivery.id}::uuid AND r.id=${id}::uuid`;
    if (snapshot !== 1) throw conflict();
    const event = await tx.auditLog.create({ data: { actor_id: p.id, entity_type: 'FOOD_REQUIREMENT', entity_id: id,
      from_state: 'PENDING', to_state: 'ACCEPTED', reason: 'Donor fulfilled the requirement with a reserved donation.', request_id: trace } });
    const reserved = await tx.auditLog.create({ data: { actor_id: p.id, entity_type: 'DONATION', entity_id: donation.id,
      from_state: 'AVAILABLE', to_state: 'RESERVED', reason: 'Reserved for a food requirement.', request_id: trace } });
    await tx.auditLog.createMany({ data: [
      { actor_id: p.id, entity_type: 'FOOD_REQUEST', entity_id: reservation.id, to_state: 'ACCEPTED', reason: 'Created for a food requirement.', request_id: trace },
      { actor_id: p.id, entity_type: 'DELIVERY', entity_id: delivery.id, to_state: 'AWAITING_CLAIM', reason: 'Created for a food requirement.', request_id: trace },
    ] });
    await tx.outbox.create({ data: { event_id: reserved.id, channel: 'SOCKET', destination: 'delivery:' + delivery.id,
      payload: { type: 'delivery-updated', deliveryId: delivery.id, status: 'AWAITING_CLAIM' } } });
    await tx.notification.createMany({ data: [
      { owner_id: requirement.orphanage_id, event_id: event.id, kind: 'FOOD_REQUIREMENT_ACCEPTED', resource_id: id },
      { owner_id: p.id, event_id: event.id, kind: 'FOOD_REQUIREMENT_ACCEPTED_BY_YOU', resource_id: id },
    ], skipDuplicates: true });
    await tx.$executeRaw`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT DISTINCT n.owner_id,${event.id}::uuid,'FOOD_REQUIREMENT_UNAVAILABLE',${id}::uuid FROM notifications n
      JOIN users u ON u.id=n.owner_id JOIN profiles profile ON profile.user_id=u.id
      JOIN food_requirements r ON r.id=${id}::uuid
      WHERE n.resource_id=${id}::uuid AND n.kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT')
        AND n.owner_id<>${p.id}::uuid AND u.role='DONOR'
        AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
        AND ST_DWithin(profile.service_point,r.location,${env.MATCH_RADIUS_M})
      ON CONFLICT(owner_id,event_id) DO NOTHING`;
    await tx.$executeRaw(Prisma.sql`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT u.id,${reserved.id}::uuid,'DELIVERY_AVAILABLE',${delivery.id}::uuid FROM users u JOIN profiles profile ON profile.user_id=u.id
      JOIN donations d ON d.id=${donation.id}::uuid WHERE u.role='VOLUNTEER' AND profile.available
      AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
      AND ST_DWithin(profile.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
      AND NOT EXISTS (SELECT 1 FROM deliveries busy WHERE busy.volunteer_id=u.id AND busy.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))
      ON CONFLICT(owner_id,event_id) DO NOTHING`);
    const reservedDonation = await tx.$executeRaw`UPDATE donations SET status='RESERVED', version=version+1
      WHERE id=${donation.id}::uuid AND status='AVAILABLE' AND use_by>clock_timestamp()`;
    if (reservedDonation !== 1) throw new AuthError(409, 'EXPIRED', 'Declared use-by time has passed.');
    const changed = await tx.$executeRaw`UPDATE food_requirements SET status='ACCEPTED', donor_id=${p.id}::uuid,
      reservation_id=${reservation.id}::uuid, updated_at=clock_timestamp()
      WHERE id=${id}::uuid AND status='PENDING' AND donor_id IS NULL AND reservation_id IS NULL AND required_by>clock_timestamp()`;
    if (changed !== 1) throw conflict();
    markWorkflowChange(tx, true);
    return { donationId: donation.id, reservationId: reservation.id, deliveryId: delivery.id };
}
export function fulfilRequirement(p: Principal, id: string, input: DonationInput, trace: string, key?: string) {
  return transaction(async tx => {
    if (!key) return fulfilRequirementInTransaction(tx, p, id, input, trace);
    await eligibleActor(tx, p, ['DONOR']);
    const lookup = { actor_id: p.id, route: `/food-requirements/${id}/fulfil`, key };
    const digest = publicationDigest(input);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(lookup)}, 0))::text`;
    const prior = await tx.idempotencyKey.findUnique({ where: { actor_id_route_key: lookup } });
    if (prior && prior.expires_at > new Date()) {
      if (prior.request_digest !== digest) throw new AuthError(409, 'IDEMPOTENCY_CONFLICT', 'This submission key was already used with different donation details.');
      return prior.result_body as unknown as { donationId: string; reservationId: string; deliveryId: string };
    }
    const result = await fulfilRequirementInTransaction(tx, p, id, input, trace);
    const saved = { request_digest: digest, result_reference: result.donationId, result_body: result, result_status: 201, expires_at: new Date(Date.now() + 30 * 86400000) };
    await tx.idempotencyKey.upsert({ where: { actor_id_route_key: lookup }, create: { ...lookup, ...saved }, update: saved });
    return result;
  });
}
requirementRouter.post('/:id/fulfil', requireRole('DONOR'), async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const input = createSchema.parse(req.body);
  const key = req.get('Idempotency-Key');
  const result = await fulfilRequirement(res.locals.principal!, id, input, res.locals.requestId!, key === undefined ? undefined : keySchema.parse(key));
  res.status(201).json({ data: result });
});
