import { Prisma, type Donation } from '../generated/prisma/client.js';
import { getPrisma } from '../database/client.js';
import { geographyPoint } from '../database/geography.js';
import { AuthError } from '../auth/service.js';
import type { DonationInput, ListInput, decodeCursor } from './schemas.js';

export type Tx = Prisma.TransactionClient;
export const db = getPrisma;
export async function lockedIdentity(tx: Tx, userId: string, sessionId?: string) {
  const users = await tx.$queryRaw<Array<{ role: string; approval: string; verified_at: Date | null }>>`
    SELECT role,approval,verified_at FROM users WHERE id=${userId}::uuid FOR SHARE`;
  const sessions = sessionId ? await tx.$queryRaw<Array<{ user_id: string; revoked_at: Date | null; consumed_at: Date | null; expires_at: Date }>>`
    SELECT user_id,revoked_at,consumed_at,expires_at FROM sessions WHERE id=${sessionId}::uuid FOR SHARE` : [];
  return { user: users[0], session: sessions[0] };
}
export async function insertDonation(tx: Tx, donorId: string, input: DonationInput) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    INSERT INTO donations (donor_id,category,description,quantity,unit,allergens,food_tags,storage_history,prepared_at,use_by,pickup_point,pickup_address,photo_id)
    VALUES (${donorId}::uuid,${input.category}::"Category",${input.description},${input.quantity}::numeric,${input.unit}::"Unit",
      ${input.allergens}::text[],${input.foodTags ?? []}::text[],${input.storageHistory},${new Date(input.preparedAt)},${new Date(input.useBy)},
      ${geographyPoint(input.pickupPoint)},${input.pickupAddress},${input.photoId ?? null}::uuid) RETURNING id`);
  return rows[0]!.id;
}
export async function lockDonation(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM donations WHERE id=${id}::uuid FOR UPDATE`;
  return tx.donation.findUnique({ where: { id } });
}
type Cursor = ReturnType<typeof decodeCursor>;
const cursorTimestamp = Prisma.sql`to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
export async function donationPage(tx: Tx, ownerId: string, query: ListInput, cursor: Cursor) {
  const status = query.status ? Prisma.sql`AND
    (CASE WHEN status IN ('AVAILABLE','RESERVED') AND use_by <= clock_timestamp() THEN 'EXPIRED' ELSE status::text END) = ${query.status}` : Prisma.empty;
  return tx.$queryRaw<Array<Donation & { cursor_time: string }>>(Prisma.sql`
    SELECT id,donor_id,category,description,quantity,unit,allergens,food_tags,storage_history,prepared_at,use_by,
      pickup_address,photo_id,status,version,created_at,${cursorTimestamp} AS cursor_time
    FROM donations WHERE donor_id=${ownerId}::uuid ${status}
      ${query.search ? Prisma.sql`AND (strpos(lower(description), lower(${query.search})) > 0 OR strpos(lower(category::text), lower(${query.search})) > 0 OR EXISTS (SELECT 1 FROM unnest(food_tags) AS tag WHERE strpos(lower(tag), lower(${query.search})) > 0))` : Prisma.empty}
      ${query.category ? Prisma.sql`AND category=${query.category}::"Category"` : Prisma.empty}
      ${cursor ? Prisma.sql`AND (created_at,id) < (${cursor.createdAt}::timestamptz,${cursor.id}::uuid)` : Prisma.empty}
    ORDER BY created_at DESC,id DESC LIMIT ${query.limit + 1}`);
}
export async function historyPage(tx: Tx, id: string, limit: number, cursor: Cursor) {
  return tx.$queryRaw<Array<{ id: string; fromState: string | null; toState: string | null; reason: string; timestamp: Date; cursor_time: string }>>(Prisma.sql`
    SELECT id,from_state AS "fromState",to_state AS "toState",reason,timestamp,
      to_char(timestamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM audit_logs WHERE entity_type='DONATION' AND entity_id=${id}::uuid
      ${cursor ? Prisma.sql`AND (timestamp,id) < (${cursor.createdAt}::timestamptz,${cursor.id}::uuid)` : Prisma.empty}
    ORDER BY timestamp DESC,id DESC LIMIT ${limit + 1}`);
}
export async function readDonation(tx: Tx, id: string, precise = true) {
  const donation = await tx.donation.findUniqueOrThrow({ where: { id } });
  const points = precise ? await tx.$queryRaw<Array<{ lat: number; lng: number }>>`
    SELECT ST_Y(pickup_point::geometry) AS lat,ST_X(pickup_point::geometry) AS lng FROM donations WHERE id=${id}::uuid` : [];
  return donationDto(donation, precise ? points[0] : undefined);
}
export function donationDto(donation: Donation, point?: { lat: number; lng: number }) {
  return {
    id: donation.id, category: donation.category, description: donation.description,
    quantity: donation.quantity.toString(), unit: donation.unit, allergens: donation.allergens, foodTags: donation.food_tags,
    storageHistory: donation.storage_history, preparedAt: donation.prepared_at.toISOString(), useBy: donation.use_by.toISOString(),
    photoId: donation.photo_id, status: effectiveStatus(donation), version: donation.version, createdAt: donation.created_at.toISOString(),
    ...(point ? { pickupPoint: point, pickupAddress: donation.pickup_address } : {}),
  };
}
export function effectiveStatus(donation: { status: string; use_by: Date }, now = new Date()) {
  return ['AVAILABLE', 'RESERVED'].includes(donation.status) && donation.use_by <= now ? 'EXPIRED' : donation.status;
}
export async function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await db().$transaction(work, { maxWait: 30000, timeout: 30000 }); }
    catch (error) {
      const adapter = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.driverAdapterError : undefined;
      const cause = adapter && typeof adapter === 'object' && 'cause' in adapter ? adapter.cause : undefined;
      const originalCode = cause && typeof cause === 'object' && 'originalCode' in cause ? String(cause.originalCode) : '';
      const retry = error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2034' || (['P2010', 'P2039'].includes(error.code) &&
          ['40001', '40P01'].includes(String(error.meta?.code ?? originalCode))));
      if (!retry) throw error;
      if (attempt >= 2) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Concurrent change; retry the command.');
      await new Promise((resolve) => setTimeout(resolve, 10 + Math.random() * 40));
    }
  }
}
