import 'dotenv/config';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';

const input = z.object({
  DATABASE_URL: z.url(),
  PROVISION_DATABASE_HOST: z.string().min(1),
  PROVISION_DATABASE_NAME: z.string().min(1),
  ADMIN_EMAIL: z.email().max(320),
  ADMIN_PASSWORD: z.string().min(12).refine((v) => Buffer.byteLength(v, 'utf8') <= 72),
  ADMIN_DISPLAY_NAME: z.string().min(1),
  ADMIN_ADULT_CONTACT: z.string().min(1),
  ADMIN_LAT: z.coerce.number().finite().min(-90).max(90),
  ADMIN_LNG: z.coerce.number().finite().min(-180).max(180),
});
let stage = 'validation';
async function main() {
  const parsed = input.parse(process.env);
  const url = new URL(parsed.DATABASE_URL);
  if (url.hostname.toLowerCase() !== parsed.PROVISION_DATABASE_HOST.toLowerCase() ||
      decodeURIComponent(url.pathname.slice(1)) !== parsed.PROVISION_DATABASE_NAME) throw new Error('Provisioning target mismatch.');
  const hash = await bcrypt.hash(parsed.ADMIN_PASSWORD, 12);
  stage = 'database transaction';
  const db = getPrisma();
  const outcome = await db.$transaction(async (tx) => {
    stage = 'advisory lock';
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(46016742002::bigint)`;
    stage = 'existing account check';
    const email = parsed.ADMIN_EMAIL.trim().toLowerCase();
    const existing = await tx.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.role === 'ADMIN' && existing.approval === 'APPROVED' && existing.verified_at) return 'already-exists';
      throw new Error('Email is already assigned to another or inactive account.');
    }
    stage = 'account creation';
    const user = await tx.user.create({ data: { email, password_hash: hash,
      role: 'ADMIN', approval: 'APPROVED', verified_at: new Date() } });
    stage = 'profile creation';
    await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,service_point) VALUES
      (${user.id}::uuid,${parsed.ADMIN_DISPLAY_NAME},${parsed.ADMIN_ADULT_CONTACT},ST_SetSRID(ST_MakePoint(${parsed.ADMIN_LNG},${parsed.ADMIN_LAT}),4326)::geography)`;
    stage = 'audit creation';
    await tx.auditLog.create({ data: { actor_id: user.id, entity_type: 'ADMIN_PROVISION', entity_id: user.id,
      to_state: 'APPROVED', reason: 'Out-of-band administrator provisioning', request_id: 'admin-provision' } });
    return 'created';
  });
  console.log(outcome === 'created' ? 'Administrator provisioned.' : 'Administrator already provisioned; credentials were not changed.');
}
main().catch((error: unknown) => { const fields = error instanceof z.ZodError ? error.issues.map(issue => issue.path.join('.')) : []; const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined; console.error('Administrator provisioning failed.', fields.length ? `Invalid fields: ${fields.join(', ')}.` : `Stage: ${stage}; cause: ${error instanceof Error ? error.name : 'unknown'}${code ? ` (${code})` : ''}.`); process.exitCode = 1; })
  .finally(() => disconnectDatabase());
