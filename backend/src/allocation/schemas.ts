import { z } from 'zod';
import { categories } from '../donations/schemas.js';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';

const numeric = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/)
  .transform(Number);
const quantity = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,3})?$/)
  .refine((v) => Number(v) > 0);
export const paging = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(512).optional(),
});
export const discoverySchema = paging
  .extend({
    lat: numeric.pipe(z.number().min(-90).max(90)).optional(),
    lng: numeric.pipe(z.number().min(-180).max(180)).optional(),
    radiusM: numeric
      .pipe(z.number().positive().max(env.MATCH_RADIUS_M))
      .default(env.MATCH_RADIUS_M),
    category: z.enum(categories).optional(),
    status: z.literal('AVAILABLE').optional(),
    unit: z.enum(['KG', 'SERVING']).optional(),
    minQuantity: quantity.optional(),
    maxQuantity: quantity.optional(),
    useByAfter: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(
    (q) => (q.lat === undefined) === (q.lng === undefined),
    'Provide both coordinates.',
  )
  .refine(
    (q) =>
      !q.minQuantity ||
      !q.maxQuantity ||
      Number(q.minQuantity) <= Number(q.maxQuantity),
    'Invalid quantity range.',
  );
export type Discovery = z.output<typeof discoverySchema>;
export const requestsSchema = paging.extend({
  status: z.enum(['ACCEPTED', 'CANCELLED']).optional(),
  allocated: z.enum(['true', 'false']).optional(),
});
export type RequestList = z.output<typeof requestsSchema>;
export const keySchema = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
export const empty = z.strictObject({});
export function unpack<T>(
  cursor: string | undefined,
  schema: z.ZodType<T>,
): T | undefined {
  if (!cursor) return;
  try {
    return schema.parse(
      JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')),
    );
  } catch {
    throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid cursor.');
  }
}
export function pack(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
