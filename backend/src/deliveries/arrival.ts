import { Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../donations/repository.js';
import type { Job } from './repository.js';

export function demoArrivalBypass(settings: NodeJS.ProcessEnv = process.env) {
  if (settings.NODE_ENV !== 'test' || settings.FG_MOBILE_TEST !== '1' || settings.FG_DEMO_ARRIVAL_BYPASS !== 'true') return false;
  try {
    const db = new URL(settings.DATABASE_URL ?? '');
    return ['postgres:', 'postgresql:'].includes(db.protocol) && db.hostname === '127.0.0.1' && (!db.port || db.port === '5432') && db.username === 'foodguard_mobile_test' && db.pathname === '/foodguard_mobile_test' && !db.search && !db.hash;
  } catch { return false; }
}

export function evaluateArrival(distanceM: number, accuracyM: number, ageSeconds: number, _phase: 'pickup' | 'dropoff' = 'pickup') {
  if (![distanceM, accuracyM, ageSeconds].every(Number.isFinite) || distanceM < 0 || accuracyM < 0 || accuracyM > 20 || ageSeconds < 0 || ageSeconds > 15) return 'unavailable' as const;
  return distanceM <= 50 ? 'arrived' as const : 'away' as const;
}
export function arrivalPermitsAction(status: ReturnType<typeof evaluateArrival>) {
  return status === 'arrived';
}
export async function arrivalForJob(tx: Tx, job: Job, phase: 'pickup' | 'dropoff') {
  const [fix] = await tx.$queryRaw<Array<{ distanceM: number | null; accuracyM: number; ageSeconds: number }>>(Prisma.sql`
    SELECT ST_Distance(l.point, ${phase === 'pickup' ? Prisma.sql`d.pickup_point` : Prisma.sql`COALESCE((to_jsonb(j)->>'destination_point')::geography, p.service_point)`}) AS "distanceM",
      l.accuracy_m AS "accuracyM", EXTRACT(EPOCH FROM (clock_timestamp() - l.captured_at))::float8 AS "ageSeconds"
    FROM deliveries j JOIN donations d ON d.id=j.donation_id JOIN profiles p ON p.user_id=j.orphanage_id
    JOIN LATERAL (SELECT point, accuracy_m, captured_at FROM location_history WHERE delivery_id=j.id AND volunteer_id=j.volunteer_id AND captured_at >= ${phase === 'pickup' ? Prisma.sql`COALESCE((j.checklist->>'headingToPickupAt')::timestamptz, clock_timestamp())` : Prisma.sql`COALESCE(j.pickup_at, clock_timestamp())`} ORDER BY captured_at DESC LIMIT 1) l ON true
    WHERE j.id=${job.id}::uuid`);
  if (!fix || fix.distanceM === null) return { phase, status: 'unavailable' as const };
  return { phase, status: evaluateArrival(Number(fix.distanceM), Number(fix.accuracyM), Number(fix.ageSeconds), phase), distanceM: Number(fix.distanceM), accuracyM: Number(fix.accuracyM) };
}
