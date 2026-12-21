import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { transaction, type Tx } from '../donations/repository.js';
import { env } from '../config/env.js';
import { event, lockedJob, type Job } from './repository.js';
import { checklistOf } from './progress.js';

// Only the current assignment's capture order counts. A later receive time cannot refresh an old capture.
const source = Prisma.sql`
 FROM deliveries j JOIN donations d ON d.id=j.donation_id
 LEFT JOIN device_assignments a ON a.delivery_id=j.id AND a.end_at IS NULL
 LEFT JOIN iot_devices dev ON dev.id=a.device_id
 LEFT JOIN risk_rules rule ON rule.id=j.rule_id
 LEFT JOIN LATERAL (
   SELECT s.quality,s.captured_at,s.evaluated_rule_id FROM sensor_readings s WHERE s.assignment_id=a.id
     AND j.pickup_at IS NOT NULL AND s.captured_at>=GREATEST(a.start_at,j.pickup_at) AND s.captured_at<=clock_timestamp()+interval '5 seconds'
   ORDER BY s.captured_at DESC,s.boot_id DESC,s.sequence DESC LIMIT 1
 ) reading ON true`;
export const monitoringOnlyCauses = ['MONITORING_UNAVAILABLE', 'MONITORING_STALE', 'MONITORING_DEGRADED', 'MONITORING_UNREVIEWED'] as const;
export function monitoringOnlyHold(reason: string | null | undefined) {
  return monitoringOnlyCauses.some(cause => cause === reason);
}
const cause = () => Prisma.sql`CASE WHEN d.use_by<=clock_timestamp() THEN 'EXPIRED' END`;
const availability = () => Prisma.sql`CASE
 WHEN a.id IS NULL THEN 'MONITORING_UNAVAILABLE'
 WHEN dev.enabled IS DISTINCT FROM true OR dev.mode::text IS DISTINCT FROM ${env.DEVICE_ENVIRONMENT}
   OR rule.category IS DISTINCT FROM d.category OR rule.demo IS DISTINCT FROM (${env.DEVICE_ENVIRONMENT}='SIMULATED') THEN 'MONITORING_UNAVAILABLE'
 WHEN reading.quality='DEGRADED' THEN 'MONITORING_DEGRADED'
 WHEN reading.captured_at IS NOT NULL AND reading.evaluated_rule_id IS DISTINCT FROM j.rule_id THEN 'MONITORING_UNREVIEWED'
 WHEN COALESCE(reading.captured_at,j.pickup_at)<=clock_timestamp()-interval '45 seconds' THEN 'MONITORING_STALE'
 END`;
// Availability alerts are retained for history, but are not food safety violations.
const blockingAlert = () => Prisma.sql`severity='CRITICAL' AND status<>'RESOLVED'
  AND cause NOT IN ('MONITORING_UNAVAILABLE','MONITORING_STALE','MONITORING_DEGRADED','MONITORING_UNREVIEWED')`;
export async function monitoring(tx: Tx, id: string) {
  const [row] = await tx.$queryRaw<
    {
      cause: string | null;
      availability: string | null;
      capturedAt: Date | null;
      quality: string | null;
      mode: string | null;
      paired: boolean;
      critical: boolean;
      warning: boolean;
    }[]
  >(Prisma.sql`
   SELECT ${cause()} AS cause,${availability()} AS availability,reading.captured_at AS "capturedAt",reading.quality,dev.mode,(a.id IS NOT NULL) AS paired,
   EXISTS (SELECT 1 FROM alerts WHERE delivery_id=j.id AND ${blockingAlert()}) AS critical,
   EXISTS (SELECT 1 FROM alerts WHERE delivery_id=j.id AND severity='WARNING' AND status<>'RESOLVED') AS warning
   ${source} WHERE j.id=${id}::uuid`);
  return row!;
}
export async function enforceHold(tx: Tx, j: Job, trace: string) {
  const m = await monitoring(tx, j.id);
  if (!['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(j.status)) return m;
  if (m.cause && j.rule_id) {
    await tx.$executeRaw`INSERT INTO alerts(delivery_id,rule_id,cause,severity) VALUES
      (${j.id}::uuid,${j.rule_id}::uuid,${m.cause},'CRITICAL')
      ON CONFLICT (delivery_id,cause) WHERE status<>'RESOLVED' DO NOTHING`;
  }
  if (['PICKED_UP', 'IN_TRANSIT'].includes(j.status) && (m.cause || m.critical)) {
    await tx.delivery.update({
      where: { id: j.id },
      data: { status: 'HOLD', version: { increment: 1 }, checklist: { ...checklistOf(j), heldStage: j.status } },
    });
    await event(
      tx,
      j,
      null,
      trace,
      'delivery-updated',
      m.cause ?? 'Unresolved critical review.',
      'HOLD',
    );
    j.checklist = { ...checklistOf(j), heldStage: j.status };
    j.status = 'HOLD';
    j.version++;
  }
  return m;
}
export async function sweepCustody() {
  const ids = await transaction((tx) =>
    tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT j.id ${source}
    WHERE j.status IN ('PICKED_UP','IN_TRANSIT') AND ((${cause()}) IS NOT NULL OR EXISTS
      (SELECT 1 FROM alerts WHERE delivery_id=j.id AND ${blockingAlert()}))
    ORDER BY j.pickup_at,j.id LIMIT 100`),
  );
  for (const { id } of ids)
    await transaction(async (tx) => {
      const job = await lockedJob(tx, id);
      if (['PICKED_UP', 'IN_TRANSIT'].includes(job.status)) await enforceHold(tx, job, randomUUID());
    });
}
