import { z } from 'zod';
import { DeliveryStatus } from '../generated/prisma/client.js';
import { paging } from '../allocation/schemas.js';
import { pointSchema } from '../database/geography.js';
import { donationFields, cancelSchema } from '../donations/schemas.js';
import { env } from '../config/env.js';

export const list = paging
  .extend({
    status: z.enum(DeliveryStatus).optional(),
    view: z.enum(['active', 'history', 'nearby', 'tracking', 'review']).optional(),
    radiusM: z.coerce.number().positive().max(env.MATCH_RADIUS_M).optional(),
  })
  .refine(
    (q) =>
      q.radiusM === undefined ||
      q.view === 'nearby' ||
      q.status === 'AWAITING_CLAIM',
    'Radius requires nearby discovery.',
  );
export type List = z.output<typeof list>;
export const availability = z.strictObject({
  available: z.boolean(),
  servicePoint: pointSchema.optional(),
});
const note = z.string().trim().min(1).max(1000);
const code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
export const device = z.strictObject({
  code,
  mode: z.enum(['SIMULATED', 'PHYSICAL']),
  credentialRef: z.string().regex(/^[A-Za-z][A-Za-z0-9_./-]{0,159}$/),
  adcMax: z.number().int().min(1).max(2147483647),
});
export const toggle = cancelSchema.extend({ enabled: z.boolean() });
export const deviceList = paging.extend({
  search: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  mode: z.enum(['PHYSICAL', 'SIMULATED']).optional(),
  enabled: z.enum(['true', 'false']).optional(),
});
export const unpairQuery = z.strictObject({
  assignmentId: z.uuid().optional(),
});
export const pairing = z.strictObject({ code });
const manualSafetyConfirmed = z.literal(true).optional();
const confirmed = (body: { manualSafetyConfirmed?: true }) => env.IOT_REQUIRED || body.manualSafetyConfirmed === true;
const safetyMessage = 'Manual food safety confirmation is required.';
export const pickup = z.strictObject({
  checklist: z.strictObject({
    identityChecked: z.literal(true),
    packagingInspected: z.literal(true),
  }),
  packagingCondition: z.literal('INTACT'),
  manualSafetyConfirmed,
}).refine(confirmed, safetyMessage);
export const review = z.strictObject({ inspection: note, disposition: note });
const outcome = donationFields
  .pick({ quantity: true, unit: true })
  .extend({ inspection: note });
export const receipt = outcome.extend({ manualSafetyConfirmed, otp: z.string().regex(/^\d{6}$/) }).refine(confirmed, safetyMessage);
export const demoChallenge = z.strictObject({ manualSafetyConfirmed: z.literal(true), inspection: note });
export const demoReceipt = outcome.extend({ manualSafetyConfirmed: z.literal(true), otp: z.string().regex(/^\d{4}$/) });
export const rejection = outcome.extend({
  reason: note,
  disposalOutcome: note,
});
export const location = pointSchema.extend({
  consent: z.literal(true),
  accuracyM: z.number().finite().nonnegative(),
  capturedAt: z.iso.datetime({ offset: true }),
});
