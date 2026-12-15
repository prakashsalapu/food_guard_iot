import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

export const pointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
}).strict();

// PostGIS geography measures metres; WGS84 construction is longitude, latitude.
export function geographyPoint(input: unknown): Prisma.Sql {
  const point = pointSchema.parse(input);
  return Prisma.sql`ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography`;
}

const matchingSchema = z.object({
  point: pointSchema,
  radiusM: z.number().finite().positive().default(5000),
  role: z.enum(['ORPHANAGE', 'VOLUNTEER']),
  unit: z.enum(['SERVING', 'KG']),
  quantity: z.string().regex(/^\d{1,9}(\.\d{1,3})?$/).refine((v) => Number(v) > 0),
  limit: z.number().int().min(1).max(100).default(25),
}).strict().refine((v) => v.unit !== 'SERVING' || Number.isInteger(Number(v.quantity)));

export function nearbyProfilesQuery(input: unknown): Prisma.Sql {
  const query = matchingSchema.parse(input);
  const point = geographyPoint(query.point);
  const eligible = query.role === 'ORPHANAGE'
    ? Prisma.sql`EXISTS (SELECT 1 FROM capacities c WHERE c.orphanage_id = p.user_id
        AND c.unit = ${query.unit}::"Unit" AND c.maximum - c.reserved >= ${query.quantity}::numeric)`
    : Prisma.sql`p.available AND NOT EXISTS (SELECT 1 FROM deliveries d
        WHERE d.volunteer_id = p.user_id AND d.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))`;
  return Prisma.sql`
    SELECT p.user_id, (round(ST_Distance(p.service_point, ${point}) / 100) * 100)::integer AS distance_m
    FROM profiles p JOIN users u ON u.id = p.user_id
    WHERE u.role = ${query.role}::"Role" AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
      AND p.service_point IS NOT NULL AND ${eligible}
      AND ST_DWithin(p.service_point, ${point}, ${query.radiusM})
    ORDER BY ST_Distance(p.service_point, ${point}), p.user_id LIMIT ${query.limit}`;
}

// Internal persistence utility only. Future services must authorize callers and
// recheck eligibility under transaction locks before reserving or claiming.
export async function findNearbyProfiles(db: Prisma.TransactionClient, input: unknown) {
  return db.$queryRaw<Array<{ user_id: string; distance_m: number }>>(nearbyProfilesQuery(input));
}
