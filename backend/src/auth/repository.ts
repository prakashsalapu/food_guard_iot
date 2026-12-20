import type { Prisma } from '../generated/prisma/client.js';
import type { Role } from '../generated/prisma/enums.js';
import { getPrisma } from '../database/client.js';

export const db = () => getPrisma();
export type Tx = Prisma.TransactionClient;
export async function lockSessionFamily(tx: Tx, family: string) {
  // Serialize refresh and revocation across API workers, including tokens whose
  // replacement row has not committed when revocation begins.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${family}, 0))`;
}
export async function createGoogleFlow(browserDigest: string, expiresAt: Date) {
  await db().googleFlow.deleteMany({ where: { expires_at: { lte: new Date() } } });
  return db().googleFlow.create({ data: { browser_digest: browserDigest, expires_at: expiresAt } });
}
export type FlowBinding = { id: string; browser_digest: string };
export function activeGoogleFlow(binding: FlowBinding) {
  return { ...binding, expires_at: { gt: new Date() } };
}
export async function lockedUser(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.user.findUnique({ where: { id } });
}
export async function profilePoint(tx: Tx, userId: string, point: { lat: number; lng: number }): Promise<void> {
  await tx.$executeRaw`UPDATE profiles SET service_point = ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}),4326)::geography WHERE user_id = ${userId}::uuid`;
}
export async function createProfile(tx: Tx, userId: string, role: Role, displayName: string, adultContact: string, point: { lat: number; lng: number }, address?: string): Promise<void> {
  await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,service_point,address,available) VALUES (${userId}::uuid, ${displayName}, ${adultContact}, ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}),4326)::geography, ${address ?? null}, ${role === 'VOLUNTEER'})`;
}
export async function readProfile(userId: string) {
  const rows = await db().$queryRaw<Array<{ user_id: string; display_name: string; adult_contact: string; image_url: string | null; address: string | null; available: boolean; lat: number; lng: number }>>`
    SELECT user_id,display_name,adult_contact,image_url,address,available,ST_Y(service_point::geometry) AS lat,ST_X(service_point::geometry) AS lng FROM profiles WHERE user_id=${userId}::uuid`;
  return rows[0];
}
