import { Prisma } from '../generated/prisma/client.js';
import { z } from 'zod';
import { geographyPoint } from '../database/geography.js';
import { cursorSchema } from '../donations/schemas.js';
import type { Principal } from '../auth/middleware.js';
import type { Tx } from '../donations/repository.js';
import { pack, unpack, type Discovery, type RequestList } from './schemas.js';
import { pickupLocality } from '../donations/pickup-locality.js';

type Food = {
  id: string;
  category: string;
  description: string;
  unit: string;
  quantity: string;
  distanceM: number;
  status: string;
  allergens: string[];
  foodTags: string[];
  preparedAt: Date;
  useBy: Date;
  expiryCursor: string;
  storageHistory: string;
  version: number;
  photoId: string | null;
  pickupAddress: string | null;
  pickupLocality: string | null;
};
export async function discover(
  tx: Tx,
  owner: string,
  q: Discovery,
  id?: string,
) {
  const origin =
    q.lat === undefined
      ? Prisma.sql`p.service_point`
      : geographyPoint({ lat: q.lat, lng: q.lng });
  const cursor = unpack(
    q.cursor,
    z.strictObject({ useBy: z.iso.datetime({ offset: true }), distanceM: z.number().int().nonnegative(), id: z.uuid() }),
  );
  const rows = await tx.$queryRaw<Food[]>(Prisma.sql`
    WITH nearby AS (SELECT d.id,d.category,d.description,d.quantity::text,d.unit,d.status,d.version,d.allergens,d.food_tags AS "foodTags",d.photo_id AS "photoId",d.pickup_address AS "pickupAddress",d.pickup_locality AS "pickupLocality",
      d.prepared_at AS "preparedAt",d.use_by AS "useBy",d.storage_history AS "storageHistory",
      to_char(d.use_by AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "expiryCursor",
      (round(ST_Distance(d.pickup_point,p.service_point)/100)*100)::int AS "distanceM"
    FROM profiles p CROSS JOIN donations d
    JOIN users u ON u.id=d.donor_id
    WHERE p.user_id=${owner}::uuid AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
      AND d.status='AVAILABLE' AND d.use_by>clock_timestamp()
      AND ST_DWithin(d.pickup_point,p.service_point,${q.radiusM})
      ${q.lat === undefined ? Prisma.empty : Prisma.sql`AND ST_DWithin(p.service_point,${origin},1)`}
      ${id ? Prisma.sql`AND d.id=${id}::uuid` : Prisma.empty}
      ${q.category ? Prisma.sql`AND d.category=${q.category}::"Category"` : Prisma.empty}
      ${q.unit ? Prisma.sql`AND d.unit=${q.unit}::"Unit"` : Prisma.empty}
      ${q.minQuantity ? Prisma.sql`AND d.quantity>=${q.minQuantity}::numeric` : Prisma.empty}
      ${q.maxQuantity ? Prisma.sql`AND d.quantity<=${q.maxQuantity}::numeric` : Prisma.empty}
      ${q.useByAfter ? Prisma.sql`AND d.use_by>${q.useByAfter}::timestamptz` : Prisma.empty})
    SELECT * FROM nearby ${cursor ? Prisma.sql`WHERE ("useBy","distanceM",id)>(${cursor.useBy}::timestamptz,${cursor.distanceM}::int,${cursor.id}::uuid)` : Prisma.empty}
    ORDER BY "useBy","distanceM",id LIMIT ${q.limit + 1}`);
  const data = rows.slice(0, q.limit),
    last = data.at(-1);
  return {
    data: data.map(({ expiryCursor: _cursor, pickupAddress, ...food }) => ({ ...food, pickupLocality: food.pickupLocality ?? pickupLocality(pickupAddress) })),
    nextCursor:
      rows.length > q.limit && last
        ? pack({ useBy: last.expiryCursor, distanceM: last.distanceM, id: last.id })
        : null,
  };
}
export async function requestPage(
  tx: Tx,
  actor: Principal,
  q: RequestList,
  donationId?: string,
) {
  const cursor = unpack(q.cursor, cursorSchema);
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      donationId: string;
      deliveryId: string;
      status: string;
      donationStatus: string;
      description: string;
      category: string;
      photoId: string | null;
      donorName: string | null;
      donorContact: string | null;
      pickupAddress: string | null;
      pickupLocality: string | null;
      quantity: string;
      unit: string;
      createdAt: string;
    }>
  >(Prisma.sql`
    SELECT r.id,r.donation_id AS "donationId",j.id AS "deliveryId",r.status,d.status AS "donationStatus",
      d.description,d.category,d.photo_id AS "photoId",donor.display_name AS "donorName",donor.adult_contact AS "donorContact",d.pickup_address AS "pickupAddress",d.pickup_locality AS "pickupLocality",
      d.quantity::text,d.unit,to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
    FROM food_requests r JOIN donations d ON d.id=r.donation_id JOIN deliveries j ON j.request_id=r.id LEFT JOIN profiles donor ON donor.user_id=d.donor_id
    WHERE ${actor.role === 'DONOR' ? Prisma.sql`d.donor_id` : Prisma.sql`r.orphanage_id`}=${actor.id}::uuid
    ${donationId ? Prisma.sql`AND d.id=${donationId}::uuid` : Prisma.empty}
    ${q.status ? Prisma.sql`AND r.status=${q.status}::"RequestStatus"` : Prisma.empty}
    ${q.allocated === 'true' ? Prisma.sql`AND r.status='ACCEPTED' AND (d.status='IN_DELIVERY' OR (d.status='RESERVED' AND d.use_by>clock_timestamp()))` : Prisma.empty}
    ${cursor ? Prisma.sql`AND (r.created_at,r.id)<(${cursor.createdAt}::timestamptz,${cursor.id}::uuid)` : Prisma.empty}
    ORDER BY r.created_at DESC,r.id DESC LIMIT ${q.limit + 1}`);
  const data = rows.slice(0, q.limit),
    last = data.at(-1);
  return {
    data: data.map(({ pickupAddress, ...row }) => ({ ...row, pickupLocality: row.pickupLocality ?? pickupLocality(pickupAddress) })),
    nextCursor:
      rows.length > q.limit && last
        ? pack({ createdAt: last.createdAt, id: last.id })
        : null,
  };
}
