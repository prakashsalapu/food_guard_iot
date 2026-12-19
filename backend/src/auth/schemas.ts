import { z } from 'zod';

export const email = z.preprocess((value) => typeof value === 'string' ? value.trim().toLowerCase() : value, z.email().max(320));
export const password = z.string().min(8).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password exceeds 72 UTF-8 bytes.');
export const point = z.strictObject({ lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180) });
const phone = z.string().trim().regex(/^(?:\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number, optionally prefixed with +91.');
export const registerSchema = z.strictObject({
  policyAccepted: z.literal(true),
  email, password, role: z.enum(['DONOR', 'ORPHANAGE', 'VOLUNTEER']),
  displayName: z.string().trim().min(1).max(160),
  adultContact: phone,
  servicePoint: point,
  address: z.string().trim().max(500).optional(),
});
export const signupCompletionSchema = registerSchema.omit({ password: true });
export const loginSchema = z.strictObject({ email, password: z.string() });
export const profileSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(160).optional(),
  adultContact: phone.optional(),
  address: z.string().trim().max(500).nullable().optional(),
  servicePoint: point.optional(),
  available: z.boolean().optional(),
  capacities: z.array(z.strictObject({ unit: z.enum(['SERVING', 'KG']), maximum: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/) })).max(2).optional(),
}).refine((value) => Object.keys(value).length > 0);
export const passwordChangeSchema = z.strictObject({ currentPassword: z.string(), newPassword: password });
