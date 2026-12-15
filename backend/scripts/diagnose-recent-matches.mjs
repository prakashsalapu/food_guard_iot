import console from 'node:console';
import process from 'node:process';
import { getPrisma, disconnectDatabase } from '../dist/database/client.js';
import { env } from '../dist/config/env.js';

try {
  const rows = await getPrisma().$queryRaw`
    SELECT d.id, d.created_at AS "createdAt", d.status::text AS status,
      d.unit::text AS unit, d.quantity::text AS quantity,
      d.use_by <= clock_timestamp() AS expired,
      (SELECT count(*)::int FROM profiles p JOIN users u ON u.id=p.user_id
        WHERE u.role='ORPHANAGE' AND u.verified_at IS NOT NULL AND u.approval IN ('APPROVED','PENDING')
        AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})) AS "recipientsWithinRadius",
      (SELECT count(*)::int FROM profiles p JOIN users u ON u.id=p.user_id
        JOIN capacities c ON c.orphanage_id=u.id AND c.unit=d.unit
        WHERE u.role='ORPHANAGE' AND u.verified_at IS NOT NULL AND u.approval IN ('APPROVED','PENDING')
        AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
        AND c.maximum-c.reserved>=d.quantity) AS "recipientsWithCapacity",
      (SELECT count(*)::int FROM notifications n WHERE n.resource_id=d.id AND n.kind='DONATION_AVAILABLE') AS notifications,
      (SELECT round(min(ST_Distance(p.service_point,d.pickup_point)))::int
        FROM profiles p JOIN users u ON u.id=p.user_id WHERE u.role='ORPHANAGE' AND u.verified_at IS NOT NULL
        AND u.approval IN ('APPROVED','PENDING')) AS "nearestM"
    FROM donations d ORDER BY d.created_at DESC LIMIT 20`;
  for (const row of rows) console.log(JSON.stringify({ ...row, createdAt: row.createdAt.toISOString() }));
} catch (error) {
  console.error('Read-only matching diagnosis failed:', error instanceof Error ? error.name : 'unknown', typeof error?.code === 'string' ? error.code : '');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
