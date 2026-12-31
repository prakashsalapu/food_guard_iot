import 'dotenv/config';
import { z } from 'zod';
import { parseDatabaseEnvironment } from './database-env.js';
const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  FRONTEND_ORIGIN: z.url().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  TEMPORARY_RELAX_EMAIL_POLICY: z.enum(['true', 'false']).optional(),
  JWT_SECRET: z.string().min(32).optional(),
  JWT_ISSUER: z.string().min(1).default('foodguard'),
  GMAIL_SENDER: z.email().optional(),
  GMAIL_CLIENT_ID: z.string().min(1).optional(),
  GMAIL_CLIENT_SECRET: z.string().min(1).optional(),
  GMAIL_REFRESH_TOKEN: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().trim().transform(value => value || undefined).optional(),
  GOOGLE_ANDROID_CLIENT_ID: z.string().trim().transform(value => value || undefined).optional(),
  FCM_ENABLED: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  FOOD_REQUIREMENTS_ENABLED: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  JWT_AUDIENCE: z.string().min(1).default('foodguard-api'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CLOUDINARY_CLOUD_NAME: z.string().regex(/^[A-Za-z0-9_-]+$/).optional(),
  CLOUDINARY_API_KEY: z.string().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  CLOUDINARY_ASSET_FOLDER: z.literal('foodguard/development/e2e').optional(),
  GEOCODING_BASE_URL: z.url().refine(value => new URL(value).origin === 'https://api.geoapify.com', 'Use the HTTPS Geoapify API endpoint.').optional(),
  GEOCODING_API_KEY: z.string().min(1).optional(),
  GOOGLE_MAPS_SERVER_API_KEY: z.string().trim().transform(value => value || undefined).optional(),
  MATCH_RADIUS_M: z.coerce.number().int().positive().max(100000).default(5000),
  // Device checks remain the default; bypass is an explicit supervised local opt-in.
  IOT_REQUIRED: z.enum(['true', 'false']).default('true').transform(value => value === 'true'),
  SUPERVISED_DEMO: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  DEVICE_ENVIRONMENT: z.enum(['PHYSICAL', 'SIMULATED']).default('PHYSICAL'),
  RECEIPT_SMTP_URL: z.url().refine(value => new URL(value).protocol === 'smtps:', 'Use TLS SMTP.').optional(),
  RECEIPT_EMAIL_FROM: z.email().optional(),
}).superRefine((value, ctx) => {
  if (value.NODE_ENV === 'production' && value.TEMPORARY_RELAX_EMAIL_POLICY === 'true') ctx.addIssue({ code: 'custom', path: ['TEMPORARY_RELAX_EMAIL_POLICY'], message: 'Temporary email policy is unavailable in production.' });
  if (!value.IOT_REQUIRED && (!value.SUPERVISED_DEMO || value.NODE_ENV === 'production')) ctx.addIssue({ code: 'custom', path: ['IOT_REQUIRED'], message: 'Hardware bypass requires SUPERVISED_DEMO=true in development or test.' });
  if (value.NODE_ENV === 'production' && !value.JWT_SECRET) ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'JWT_SECRET is required in production.' });
  if (value.NODE_ENV === 'production' && !value.FRONTEND_ORIGIN.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['FRONTEND_ORIGIN'], message: 'Production frontend origin requires HTTPS.' });
  if (value.COOKIE_SAME_SITE === 'none' && !value.FRONTEND_ORIGIN.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['COOKIE_SAME_SITE'], message: 'Cross-site cookies require HTTPS.' });
});
const parsed = schema.parse(process.env);
export const env = { ...parsed, TEMPORARY_RELAX_EMAIL_POLICY: parsed.TEMPORARY_RELAX_EMAIL_POLICY ? parsed.TEMPORARY_RELAX_EMAIL_POLICY === 'true' : parsed.NODE_ENV !== 'production', ...parseDatabaseEnvironment(process.env) };
