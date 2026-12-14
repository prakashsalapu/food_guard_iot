import { Prisma, type DeliveryStatus } from '../generated/prisma/client.js';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';
import type { Principal } from '../auth/middleware.js';
import { eligibleActor } from '../donations/service.js';
import { transaction, type Tx } from '../donations/repository.js';
import { pack, unpack } from '../allocation/schemas.js';
import { cursorSchema } from '../donations/schemas.js';
import type { List } from './schemas.js';

export const denied = () => new AuthError(403, 'FORBIDDEN', 'Access denied.');
export const missing = () =>
  new AuthError(404, 'NOT_FOUND', 'Resource not found.');
export const conflict = (message = 'Delivery state has changed.') =>
  new AuthError(409, 'STATE_CONFLICT', message);
export function operation<T>(
  actor: Principal,
  roles: Principal['role'][],
  work: (tx: Tx) => Promise<T>,
) {
  return transaction(async (tx) => {
    await eligibleActor(tx, actor, roles);
    return work(tx);
  });
}
export const roles: Principal['role'][] = [
  'ADMIN',
  'DONOR',
  'ORPHANAGE',
  'VOLUNTEER',
];
export const terminal: DeliveryStatus[] = [
  'DELIVERED',
  'REJECTED',
  'CANCELLED',
];
export async function lockedJob(tx: Tx, id: string) {
  // Same ordering as reservation cancellation and expiry. The lot ID cannot change.
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT d.id FROM donations d JOIN deliveries j ON j.donation_id=d.id
    WHERE j.id=${id}::uuid FOR UPDATE OF d`;
  if (!rows.length) throw missing();
  await tx.$queryRaw`SELECT id FROM deliveries WHERE id=${id}::uuid FOR UPDATE`;
  return tx.delivery.findUniqueOrThrow({
    where: { id },
    include: { donation: true, request: true },
  });
}
export type Job = Awaited<ReturnType<typeof lockedJob>>;
export function related(p: Principal, j: Job) {
  return (
    p.role === 'ADMIN' ||
    (p.role === 'DONOR' && j.donation.donor_id === p.id) ||
    (p.role === 'VOLUNTEER' && j.volunteer_id === p.id) ||
    (p.role === 'ORPHANAGE' && j.orphanage_id === p.id)
  );
}
export async function now(tx: Tx) {
  const [row] = await tx.$queryRaw<
    { at: Date }[]
  >`SELECT clock_timestamp() AS at`;
  return row!.at;
}
export const summary = (j: {
  id: string;
  status: DeliveryStatus;
  version: number;
}) => ({ id: j.id, status: j.status, version: j.version });

export function nearbyWhere(volunteer: string, radius: number) {
  return Prisma.sql`j.status='AWAITING_CLAIM' AND j.volunteer_id IS NULL AND d.status='RESERVED'
    AND r.status='ACCEPTED' AND d.use_by>clock_timestamp() AND p.available
    AND EXISTS (SELECT 1 FROM users u WHERE u.id=d.donor_id AND (u.approval='APPROVED' OR (${env.DEV_SKIP_APPROVAL} AND u.approval='PENDING')) AND u.verified_at IS NOT NULL)
    AND EXISTS (SELECT 1 FROM users u WHERE u.id=j.orphanage_id AND (u.approval='APPROVED' OR (${env.DEV_SKIP_APPROVAL} AND u.approval='PENDING')) AND u.verified_at IS NOT NULL)
    AND ST_DWithin(d.pickup_point,p.service_point,${radius})
    AND NOT EXISTS (SELECT 1 FROM deliveries busy WHERE busy.volunteer_id=${volunteer}::uuid
      AND busy.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))`;
}
export async function page(tx: Tx, p: Principal, q: List, id?: string) {
  const cursor = unpack(q.cursor, cursorSchema);
  const nearby =
    p.role === 'VOLUNTEER'
      ? nearbyWhere(p.id, q.radiusM ?? env.MATCH_RADIUS_M)
      : Prisma.sql`false`;
  const own = {
    ADMIN: Prisma.sql`true`,
    DONOR: Prisma.sql`d.donor_id=${p.id}::uuid`,
    ORPHANAGE: Prisma.sql`j.orphanage_id=${p.id}::uuid`,
    VOLUNTEER: Prisma.sql`j.volunteer_id=${p.id}::uuid`,
  }[p.role];
  if (q.view === 'nearby' && p.role !== 'VOLUNTEER') throw denied();
  const scope =
    q.view === 'nearby'
      ? nearby
      : q.view
        ? own
        : Prisma.sql`((${own}) OR (${nearby}))`;
  const rows = await tx.$queryRaw<
    {
      id: string;
      status: DeliveryStatus;
      version: number;
      category: string;
      quantity: string;
      unit: string;
      useBy: Date;
      distanceM: number | null;
      createdAt: string;
    }[]
  >(Prisma.sql`
    SELECT j.id,j.status,j.version,d.category,d.quantity::text,d.unit,d.use_by AS "useBy",
    CASE WHEN j.status='AWAITING_CLAIM' AND ${p.role}='VOLUNTEER' THEN (round(ST_Distance(p.service_point,d.pickup_point)/100)*100)::int END AS "distanceM",
    to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
    FROM deliveries j JOIN food_requests r ON r.id=j.request_id JOIN donations d ON d.id=j.donation_id
    LEFT JOIN profiles p ON p.user_id=${p.id}::uuid WHERE (${scope})
    ${id ? Prisma.sql`AND j.id=${id}::uuid` : Prisma.empty}
    ${q.status ? Prisma.sql`AND j.status=${q.status}::"DeliveryStatus"` : Prisma.empty}
    ${q.view === 'history' ? Prisma.sql`AND j.status IN ('DELIVERED','REJECTED','CANCELLED')` : Prisma.empty}
    ${q.view === 'active' ? Prisma.sql`AND j.status NOT IN ('DELIVERED','REJECTED','CANCELLED')` : Prisma.empty}
    ${cursor ? Prisma.sql`AND (r.created_at,j.id)<(${cursor.createdAt}::timestamptz,${cursor.id}::uuid)` : Prisma.empty}
    ORDER BY r.created_at DESC,j.id DESC LIMIT ${q.limit + 1}`);
  return paginated(rows, q.limit);
}
export function paginated<T extends { id: string; createdAt: string }>(
  rows: T[],
  limit: number,
) {
  const data = rows.slice(0, limit),
    last = data.at(-1);
  return {
    data,
    nextCursor:
      last && rows.length > limit
        ? pack({ id: last.id, createdAt: last.createdAt })
        : null,
  };
}
export const uuidCursor = z.strictObject({ id: z.uuid() });

export async function event(
  tx: Tx,
  j: Job,
  actor: string | null,
  trace: string,
  kind: string,
  reason: string,
  to = j.status,
  from = j.status,
) {
  const audit = await tx.auditLog.create({
    data: {
      entity_type: 'DELIVERY',
      entity_id: j.id,
      actor_id: actor,
      request_id: trace,
      from_state: from,
      to_state: to,
      reason,
    },
  });
  const owners = [
    ...new Set(
      [j.donation.donor_id, j.orphanage_id, j.volunteer_id].filter(
        (x): x is string => !!x,
      ),
    ),
  ];
  if (kind !== 'location-updated')
    await tx.notification.createMany({
      data: owners.map((owner_id) => ({
        owner_id,
        event_id: audit.id,
        kind,
        resource_id: j.id,
      })),
    });
  const { version } = await tx.delivery.findUniqueOrThrow({
    where: { id: j.id },
    select: { version: true },
  });
  await tx.outbox.create({
    data: {
      event_id: audit.id,
      channel: 'SOCKET',
      destination: 'delivery:' + j.id,
      payload: { type: kind, deliveryId: j.id, status: to, version },
    },
  });
  if (to === 'AWAITING_CLAIM' && from === 'ASSIGNED') {
    await tx.$executeRaw`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT p.user_id,${audit.id}::uuid,'DELIVERY_AVAILABLE',${j.id}::uuid FROM profiles p
      JOIN users u ON u.id=p.user_id JOIN donations d ON d.id=${j.donation_id}::uuid
      WHERE p.available AND u.role='VOLUNTEER' AND u.verified_at IS NOT NULL AND (u.approval='APPROVED' OR (${env.DEV_SKIP_APPROVAL} AND u.approval='PENDING'))
        AND d.use_by>clock_timestamp() AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
        AND NOT EXISTS (SELECT 1 FROM deliveries busy WHERE busy.volunteer_id=p.user_id
          AND busy.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))
      ON CONFLICT(owner_id,event_id) DO NOTHING`;
  }
}
export async function endPair(tx: Tx, id: string) {
  return tx.$executeRaw`UPDATE device_assignments SET end_at=GREATEST(start_at,clock_timestamp())
    WHERE delivery_id=${id}::uuid AND end_at IS NULL`;
}
