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
async function main() {
  const parsed = input.parse(process.env);
  const url = new URL(parsed.DATABASE_URL);
  if (url.hostname.toLowerCase() !== parsed.PROVISION_DATABASE_HOST.toLowerCase() ||
      decodeURIComponent(url.pathname.slice(1)) !== parsed.PROVISION_DATABASE_NAME) throw new Error('Provisioning target mismatch.');
  const hash = await bcrypt.hash(parsed.ADMIN_PASSWORD, 12);
  const db = getPrisma();
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(46016742002::bigint)`;
    if (await tx.user.count({ where: { role: 'ADMIN' } })) throw new Error('Administrator already exists.');
    const user = await tx.user.create({ data: { email: parsed.ADMIN_EMAIL.trim().toLowerCase(), password_hash: hash,
      role: 'ADMIN', approval: 'APPROVED', verified_at: new Date() } });
    await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,service_point) VALUES
      (${user.id}::uuid,${parsed.ADMIN_DISPLAY_NAME},${parsed.ADMIN_ADULT_CONTACT},ST_SetSRID(ST_MakePoint(${parsed.ADMIN_LNG},${parsed.ADMIN_LAT}),4326)::geography)`;
    await tx.auditLog.create({ data: { actor_id: user.id, entity_type: 'ADMIN_PROVISION', entity_id: user.id,
      to_state: 'APPROVED', reason: 'Out-of-band initial administrator provisioning', request_id: 'admin-provision' } });
  });
  console.log('Initial administrator provisioned.');
}
main().catch(() => { console.error('Administrator provisioning failed. Verify target, inputs and existing administrator state.'); process.exitCode = 1; })
  .finally(() => disconnectDatabase());
