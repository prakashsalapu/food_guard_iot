import type { Prisma } from '../generated/prisma/client.js';
import { getPrisma } from '../database/client.js';

export const db = () => getPrisma();
export type Tx = Prisma.TransactionClient;
export async function profilePoint(tx: Tx, userId: string, point: { lat: number; lng: number }): Promise<void> {
  await tx.$executeRaw`UPDATE profiles SET service_point = ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}),4326)::geography WHERE user_id = ${userId}::uuid`;
}
export async function createProfile(tx: Tx, userId: string, displayName: string, adultContact: string, point: { lat: number; lng: number }): Promise<void> {
  await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,service_point) VALUES (${userId}::uuid, ${displayName}, ${adultContact}, ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}),4326)::geography)`;
}
export async function readProfile(userId: string) {
  const rows = await db().$queryRaw<Array<{ user_id: string; display_name: string; adult_contact: string; address: string | null; available: boolean; lat: number; lng: number }>>`
    SELECT user_id,display_name,adult_contact,address,available,ST_Y(service_point::geometry) AS lat,ST_X(service_point::geometry) AS lng FROM profiles WHERE user_id=${userId}::uuid`;
  return rows[0];
}
