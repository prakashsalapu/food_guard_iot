import { z } from 'zod';

export const roleSchema = z.enum(['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER']);
export type Role = z.infer<typeof roleSchema>;
export const publicRoleSchema = z.enum(['DONOR', 'ORPHANAGE', 'VOLUNTEER']);
const email = z
  .email('Enter a valid email address.')
  .max(320)
  .transform((value) => value.toLowerCase());
export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    'Use at most 72 UTF-8 bytes.',
  )
  .refine(value => /[A-Z]/.test(value), 'Include an uppercase letter.')
  .refine(value => /[a-z]/.test(value), 'Include a lowercase letter.')
  .refine(value => /[0-9]/.test(value), 'Include a number.')
  .refine(value => /[^A-Za-z0-9\s]/.test(value), 'Include a special character.');
export const pointSchema = z.strictObject({
  lat: z.number('Enter a latitude.').finite().min(-90).max(90),
  lng: z.number('Enter a longitude.').finite().min(-180).max(180),
});
const displayName = z.string().trim().min(1, 'Enter a display name.').max(160);
const adultContact = z.string().trim().regex(/^(?:\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number, optionally prefixed with +91.');
export const loginSchema = z.strictObject({
  email: z.string().trim().pipe(email),
  password: z.string().min(1, 'Enter your password.'),
});
export const registrationSchema = z.strictObject({
  policyAccepted: z.literal(true, { error: 'Please accept the Privacy Policy and Terms of Service.' }),
  email: z.string().trim().pipe(email),
  password: passwordSchema,
  role: publicRoleSchema,
  displayName,
  adultContact,
  servicePoint: pointSchema,
  address: z.string().trim().max(500).optional(),
});
export const profileUpdateSchema = z.strictObject({
  displayName,
  adultContact,
  address: z.string().trim().max(500).nullable(),
  servicePoint: pointSchema,
  available: z.boolean().optional(),

});
export const passwordChangeSchema = z.strictObject({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: passwordSchema,
});
export const userSchema = z.object({
  id: z.uuid(),
  email: z.email().optional(),
  role: roleSchema,
  approval: z.enum(['PENDING', 'APPROVED', 'SUSPENDED']),
  verified: z.boolean(),
  verificationRequired: z.boolean().optional(),
  operational: z.boolean().optional(),
  policyAccepted: z.boolean().optional(),
});
export const sessionResultSchema = z.object({
  accessToken: z.string().min(1),
  csrfToken: z.string().min(1),
  user: userSchema,
});
export const profileSchema = z.object({
  imageUrl: z.string().nullable().optional(),
  displayName: z.string(),
  adultContact: z.string(),
  address: z.string().nullable(),
  servicePoint: pointSchema,
  available: z.boolean(),

});
export const sessionsSchema = z.array(
  z.object({ id: z.uuid(), expiresAt: z.iso.datetime(), current: z.boolean().default(false),
    userAgent: z.string().nullish(), createdAt: z.iso.datetime().nullish(), lastActivityAt: z.iso.datetime().nullish() }),
);
export type User = z.infer<typeof userSchema>;
export type SessionResult = z.infer<typeof sessionResultSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RegistrationInput = z.infer<typeof registrationSchema>;
export type ProfileInput = z.infer<typeof profileUpdateSchema>;
export type PasswordInput = z.infer<typeof passwordChangeSchema>;
export const roleNames: Record<Role, string> = {
  ADMIN: 'Administrator',
  DONOR: 'Donor',
  ORPHANAGE: 'Orphanage',
  VOLUNTEER: 'Volunteer',
};
export const dashboardPath = (role: Role) => `/${role.toLowerCase()}/dashboard`;
export const isOperational = (user: User) =>
  user.approval !== 'SUSPENDED' && (user.operational ?? (user.role === 'ADMIN'
    ? user.verified && user.approval === 'APPROVED'
    : user.approval === 'APPROVED' || (user.approval === 'PENDING' && user.verified)));
export const homePath = (user: User) =>
  isOperational(user) ? dashboardPath(user.role) : '/account/status';
