import { arrivalForJob, demoArrivalBypass } from './arrival.js';
import { headingRecorded } from './progress.js';
import { env } from '../config/env.js';
import type { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import type { Principal } from '../auth/middleware.js';
import { geographyPoint } from '../database/geography.js';
import { paging, unpack } from '../allocation/schemas.js';
import { cursorSchema } from '../donations/schemas.js';
import { pickupLocality } from '../donations/pickup-locality.js';
import type { Tx } from '../donations/repository.js';
import { deliveryProgress } from './progress.js';
import { actions } from './lifecycle.js';
import { enforceHold, monitoring, monitoringOnlyHold } from './monitoring.js';
import { notifyAvailableTasks } from '../notifications/matching.js';
import {
  conflict,
  denied,
  event,
  lockedJob,
  missing,
  operation,
  page,
  paginated,
  related,
  roles,
  terminal,
  type Job,
} from './repository.js';
import type * as s from './schemas.js';

// Destination snapshots are set when a requirement is fulfilled. Ordinary
// reservations retain the existing profile-location behavior.
export const deliveryDestinationProjection = Prisma.sql`COALESCE(to_jsonb(j)->>'destination_address', o.address) AS "dropoffAddress",
    ST_Y(COALESCE((to_jsonb(j)->>'destination_point')::geography, o.service_point)::geometry) AS "dropoffLat",
    ST_X(COALESCE((to_jsonb(j)->>'destination_point')::geography, o.service_point)::geometry) AS "dropoffLng"`;
export function preciseAddresses(tx: Tx, deliveryId: string, donationId: string, orphanageId: string) {
  return tx.$queryRaw<object[]>(Prisma.sql`SELECT d.pickup_address AS "pickupAddress",
    ST_Y(d.pickup_point::geometry) AS "pickupLat", ST_X(d.pickup_point::geometry) AS "pickupLng",
    donor.display_name AS "donorName", o.display_name AS "recipientName",
    ${deliveryDestinationProjection},
    CASE WHEN o.contact_consent THEN o.adult_contact END AS "recipientContact",
    CASE WHEN donor.contact_consent THEN donor.adult_contact END AS "donorContact"
    FROM donations d JOIN deliveries j ON j.id=${deliveryId}::uuid AND j.donation_id=d.id
    JOIN profiles donor ON donor.user_id=d.donor_id
    JOIN profiles o ON o.user_id=${orphanageId}::uuid
    WHERE d.id=${donationId}::uuid`);
}

export function availability(
  p: Principal,
  input: z.output<typeof s.availability>,
) {
  return operation(p, ['VOLUNTEER'], async (tx) => {
    const [row] = await tx.$queryRaw<
      { available: boolean; lat: number; lng: number }[]
    >(Prisma.sql`UPDATE profiles SET available=${input.available}
      ${input.servicePoint ? Prisma.sql`,service_point=${geographyPoint(input.servicePoint)}` : Prisma.empty}
      WHERE user_id=${p.id}::uuid RETURNING available,ST_Y(service_point::geometry) AS lat,ST_X(service_point::geometry) AS lng`);
    if (!row) throw missing();
    if (row.available) await notifyAvailableTasks(tx, p.id);
    return {
      available: row.available,
      servicePoint: { lat: row.lat, lng: row.lng },
    };
  });
}
export function listJobs(p: Principal, q: s.List) {
  return operation(p, roles, (tx) => page(tx, p, q));
}
export function dashboardSummary(p: Principal) {
  return operation(p, roles, async tx => {
    const scope = {
      ADMIN: Prisma.sql`true`, DONOR: Prisma.sql`d.donor_id=${p.id}::uuid`,
      ORPHANAGE: Prisma.sql`j.orphanage_id=${p.id}::uuid`,
      VOLUNTEER: Prisma.sql`j.volunteer_id=${p.id}::uuid`,
    }[p.role];
    const [result] = await tx.$queryRaw<Array<{
      active: number; activeRequests: number; completed: number;
      categories: Array<{ category: string; count: number }>;
      activity: Array<{ name: string; pickups: number; deliveries: number }>;
    }>>(Prisma.sql`WITH owned AS (
      SELECT j.status,j.pickup_at,j.completed_at,d.category,d.status AS donation_status,d.use_by
      FROM deliveries j JOIN donations d ON d.id=j.donation_id WHERE ${scope}
    ) SELECT count(*) FILTER (WHERE status NOT IN ('DELIVERED','REJECTED','CANCELLED'))::integer AS active,
      count(*) FILTER (WHERE status NOT IN ('DELIVERED','REJECTED','CANCELLED') AND donation_status IN ('RESERVED','IN_DELIVERY')
        AND (donation_status='IN_DELIVERY' OR use_by>now()))::integer AS "activeRequests",
      count(*) FILTER (WHERE status='DELIVERED')::integer AS completed,
      COALESCE((SELECT jsonb_agg(c) FROM (SELECT category,count(*)::integer AS count FROM owned WHERE status='DELIVERED' GROUP BY category) c),'[]'::jsonb) AS categories,
      COALESCE((SELECT jsonb_agg(a ORDER BY a.name) FROM (
        SELECT to_char(month,'YYYY-MM') AS name,
          count(*) FILTER (WHERE pickup_at>=month AND pickup_at<month+interval '1 month')::integer AS pickups,
          count(*) FILTER (WHERE status='DELIVERED' AND completed_at>=month AND completed_at<month+interval '1 month')::integer AS deliveries
        FROM generate_series(date_trunc('month',now())-interval '5 months',date_trunc('month',now()),interval '1 month') month
        LEFT JOIN owned ON (pickup_at>=month AND pickup_at<month+interval '1 month') OR (completed_at>=month AND completed_at<month+interval '1 month')
        GROUP BY month) a),'[]'::jsonb) AS activity FROM owned`);
    return result!;
  });
}
export function detail(p: Principal, id: string, trace: string) {
  return operation(p, roles, async (tx) => {
    let j = await tx.delivery.findUnique({ where: { id }, include: { donation: true, request: true } });
    if (!j) throw missing();
    if (!related(p, j)) {
      const [coarse] = (await page(tx, p, { limit: 1, view: 'nearby' }, id))
        .data;
      if (!coarse) {
        const notified = p.role === 'VOLUNTEER' && await tx.notification.count({ where: { owner_id: p.id, kind: 'DELIVERY_AVAILABLE', resource_id: id } });
        if (!notified) throw denied();
        const d = j.donation;
        const availability = j.status === 'CANCELLED' || d.status === 'CANCELLED' ? 'CANCELLED' : d.status === 'EXPIRED' || (!j.pickup_at && d.use_by <= new Date()) ? 'EXPIRED' : j.volunteer_id && !terminal.includes(j.status) ? 'ALREADY_ASSIGNED' : 'UNAVAILABLE';
        return { id, status: j.status, version: j.version, category: d.category, description: d.description, quantity: d.quantity.toString(), unit: d.unit, useBy: d.use_by, photoId: d.photo_id, foodTags: d.food_tags, allergens: d.allergens, preparedAt: d.prepared_at, pickupLocality: pickupLocality(d.pickup_address), availability, permittedActions: [] };
      }
      return { ...coarse, permittedActions: ['claim'] };
    }
    let m = await monitoring(tx, id);
    // Ordinary dashboard projections must not serialize on the custody write lock.
    // A detected incident still locks and rechecks the current job before holding it.
    if (['PICKED_UP', 'IN_TRANSIT'].includes(j.status) && (m.cause || m.critical)) {
      j = await lockedJob(tx, id);
      m = await enforceHold(tx, j, trace);
    }
    const expiredBeforePickup = !j.pickup_at && m.cause === 'EXPIRED';
    const precise =
      !terminal.includes(j.status) &&
      j.status !== 'AWAITING_CLAIM' &&
      !expiredBeforePickup;
    const pairing = await tx.deviceAssignment.findFirst({
      where: {
        delivery_id: id,
        ...(terminal.includes(j.status) ? {} : { end_at: null }),
      },
      orderBy: { start_at: 'desc' },
      select: {
        device: { select: { code: true, mode: true, enabled: true } },
        start_at: true,
        end_at: true,
      },
    });
    const [addresses] = precise
      ? await preciseAddresses(tx, id, j.donation_id, j.orphanage_id)
      : [];
    const volunteer =
      j.volunteer_id
        ? await tx.profile.findUnique({
            where: { user_id: j.volunteer_id },
            select: { display_name: true, adult_contact: true, contact_consent: true },
          })
        : null;
    const outcome = ['DELIVERED', 'REJECTED'].includes(j.status)
      ? await tx.wasteRecord.findUnique({
          where: { delivery_id: id },
          select: {
            accepted_quantity: true,
            rejected_quantity: true,
            unit: true,
            reason: true,
            disposal_outcome: true,
          },
        })
      : null;
    const timeline = [
        ...(await tx.auditLog.findMany({ where: { entity_type: 'DONATION', entity_id: j.donation_id, from_state: null, to_state: 'AVAILABLE', timestamp: { lte: j.request.created_at } }, select: { id: true, to_state: true, timestamp: true }, orderBy: [{ timestamp: 'asc' }, { id: 'asc' }], take: 1 })),
        { id: j.request_id, to_state: 'RESERVED', timestamp: j.request.created_at },
        ...(await tx.auditLog.findMany({ where: { entity_type: 'DELIVERY', entity_id: id, to_state: { not: null } },
          select: { id: true, from_state: true, to_state: true, timestamp: true }, orderBy: [{ timestamp: 'asc' }, { id: 'asc' }] })).filter(e => e.to_state !== e.from_state),
      ];
    const progress = deliveryProgress(j, timeline);
    const hold = j.status === 'HOLD' ? await tx.auditLog.findFirst({ where: { entity_type: 'DELIVERY', entity_id: id, to_state: 'HOLD', OR: [{ from_state: { not: 'HOLD' } }, { from_state: null }] }, orderBy: [{ timestamp: 'desc' }, { id: 'desc' }], select: { reason: true, from_state: true, actor_id: true } }) : null;
    const criticalAlerts = j.status === 'HOLD' ? await tx.alert.findMany({ where: { delivery_id: id, severity: 'CRITICAL', status: { not: 'RESOLVED' }, cause: { notIn: ['MONITORING_UNAVAILABLE', 'MONITORING_STALE', 'MONITORING_DEGRADED', 'MONITORING_UNREVIEWED'] } }, select: { cause: true }, orderBy: { created_at: 'desc' } }) : [];
    return {
      id,
      status: j.status,
      progressStatus: progress.current,
      holdReason: m.cause ?? (criticalAlerts.map(alert => alert.cause).join(', ') || hold?.reason || null),
      progress,
      timeline,
      version: j.version,
      donationId: j.donation_id,
      category: j.donation.category,
      description: j.donation.description,
      pickupLocality: pickupLocality(j.donation.pickup_address),
      foodTags: j.donation.food_tags,
      allergens: j.donation.allergens,
      storageHistory: j.donation.storage_history,
      preparedAt: j.donation.prepared_at,
      photoId: j.donation.photo_id,
      volunteerContact: precise && volunteer?.contact_consent ? volunteer.adult_contact : null,
      volunteer: volunteer ? { displayName: volunteer.display_name } : null,
      outcome: outcome
        ? {
            acceptedQuantity: outcome.accepted_quantity.toString(),
            rejectedQuantity: outcome.rejected_quantity.toString(),
            unit: outcome.unit,
            reason: outcome.reason,
            disposalOutcome: outcome.disposal_outcome,
          }
        : null,
      requestId: j.request_id,
      pickupAt: j.pickup_at,
      completedAt: j.completed_at,
      quantity: j.donation.quantity.toString(),
      unit: j.donation.unit,
      useBy: j.donation.use_by,
      mode: pairing?.device.mode ?? null,
      assignment: pairing
        ? {
            mode: pairing.device.mode,
            enabled: pairing.device.enabled,
            startAt: pairing.start_at,
            endAt: pairing.end_at,
            ...(p.role === 'ADMIN' || p.id === j.volunteer_id
              ? { code: pairing.device.code }
              : {}),
          }
        : null,
      iotRequired: env.IOT_REQUIRED,
      monitoringAvailability: m.availability,
      latestCaptureAt: m.capturedAt,
      quality: m.quality,
      risk:
        j.status === 'HOLD'
          ? 'HOLD'
          : !m.paired || m.cause || m.availability || !m.quality
            ? 'UNKNOWN'
            : m.warning
              ? 'WARNING'
              : 'MONITORING',
      permittedActions: expiredBeforePickup
        ? []
        : actions(p, j).filter(a => a !== 'heading' || !(j.checklist && typeof j.checklist === 'object' && !Array.isArray(j.checklist) && j.checklist.headingToPickupAt)).filter(
            (a) =>
              a === 'manual-resume' ? !!hold && hold.actor_id === null && monitoringOnlyHold(hold.reason) && ['PICKED_UP', 'IN_TRANSIT'].includes(hold.from_state ?? '') && !m.critical && !m.cause : !['resume', 'volunteer-receipt'].includes(a) ||
              (!m.critical && !m.cause),
          ),
      ...addresses,
    };
  });
}
function gpsAccess(p: Principal, j: Job) {
  if (!related(p, j)) throw denied();
  if (!['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(j.status))
    throw conflict('Location is available during an assigned delivery.');
}
export function postLocation(
  p: Principal,
  id: string,
  b: z.output<typeof s.location>,
  trace: string,
) {
  return operation(p, ['VOLUNTEER'], async (tx) => {
    const j = await lockedJob(tx, id);
    gpsAccess(p, j);
    const [row] = await tx.$queryRaw<
      { id: string; capturedAt: Date; receivedAt: Date }[]
    >(Prisma.sql`INSERT INTO location_history
      (delivery_id,volunteer_id,captured_at,point,accuracy_m) SELECT j.id,${p.id}::uuid,${b.capturedAt}::timestamptz,${geographyPoint({ lat: b.lat, lng: b.lng })},${b.accuracyM}
      FROM deliveries j JOIN food_requests r ON r.id=j.request_id
      WHERE j.id=${id}::uuid AND j.volunteer_id=${p.id}::uuid
      AND ${b.capturedAt}::timestamptz BETWEEN GREATEST(r.created_at, clock_timestamp()-interval '60 seconds',
        (SELECT MAX(a.timestamp) FROM audit_logs a WHERE a.entity_type='DELIVERY' AND a.entity_id=j.id
          AND a.actor_id=j.volunteer_id AND a.from_state='AWAITING_CLAIM' AND a.to_state='ASSIGNED')) AND clock_timestamp()+interval '30 seconds'
      AND ${b.capturedAt}::timestamptz > COALESCE((SELECT MAX(l.captured_at) FROM location_history l WHERE l.delivery_id=j.id AND l.volunteer_id=j.volunteer_id AND l.received_at >= (SELECT MAX(a.timestamp) FROM audit_logs a WHERE a.entity_type='DELIVERY' AND a.entity_id=j.id AND a.actor_id=j.volunteer_id AND a.from_state='AWAITING_CLAIM' AND a.to_state='ASSIGNED')), '-infinity'::timestamptz)
      AND EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type='DELIVERY' AND a.entity_id=j.id
        AND a.actor_id=j.volunteer_id AND a.from_state='AWAITING_CLAIM' AND a.to_state='ASSIGNED')
      ON CONFLICT DO NOTHING RETURNING id,captured_at AS "capturedAt",received_at AS "receivedAt"`);
    if (!row)
      throw conflict(
        'Location timestamp is outside custody or already recorded.',
      );
    await enforceHold(tx, j, trace);
    await event(
      tx,
      j,
      p.id,
      trace,
      'location-updated',
      'Consented location updated.',
      undefined,
      undefined,
      { location: { id: row.id, capturedAt: row.capturedAt.toISOString(), receivedAt: row.receivedAt.toISOString(), lat: b.lat, lng: b.lng, accuracyM: b.accuracyM, stale: false } },
    );
    return row;
  });
}
export function locations(
  p: Principal,
  id: string,
  q: z.output<typeof paging>,
  latest: boolean,
) {
  return operation(p, roles, async (tx) => {
    const job = await lockedJob(tx, id);
    gpsAccess(p, job);
    const c = unpack(q.cursor, cursorSchema);
    const rows = await tx.$queryRaw<
      {
        id: string;
        createdAt: string;
        capturedAt: Date;
        receivedAt: Date;
        accuracyM: number;
        lat: number;
        lng: number;
        stale: boolean;
      }[]
    >(Prisma.sql`
      SELECT id,captured_at AS "capturedAt",received_at AS "receivedAt",accuracy_m AS "accuracyM",ST_Y(point::geometry) AS lat,ST_X(point::geometry) AS lng,
      received_at < clock_timestamp()-interval '60 seconds' OR captured_at < clock_timestamp()-interval '60 seconds' AS stale,
      to_char(captured_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
      FROM location_history WHERE delivery_id=${id}::uuid AND volunteer_id=${job.volunteer_id}::uuid
      AND captured_at >= (SELECT MAX(a.timestamp) FROM audit_logs a WHERE a.entity_type='DELIVERY' AND a.entity_id=${id}::uuid
        AND a.actor_id=${job.volunteer_id}::uuid AND a.from_state='AWAITING_CLAIM' AND a.to_state='ASSIGNED')
      ${c ? Prisma.sql`AND (captured_at,id)<(${c.createdAt}::timestamptz,${c.id}::uuid)` : Prisma.empty}
      ORDER BY captured_at DESC,id DESC LIMIT ${latest ? 1 : q.limit + 1}`);
    // Cursor metadata belongs to history pagination, not the strict public GPS
    // point contract consumed by donor and volunteer tracking.
    const point = rows[0];
    return latest ? { data: point ? { id: point.id, capturedAt: point.capturedAt, receivedAt: point.receivedAt,
      accuracyM: point.accuracyM, lat: point.lat, lng: point.lng, stale: point.stale } : null } : paginated(rows, q.limit);
  });
}
export function alerts(p: Principal, id: string, q: z.output<typeof paging>) {
  return operation(p, roles, async (tx) => {
    const j = await lockedJob(tx, id);
    if (!related(p, j)) throw denied();
    const c = unpack(q.cursor, cursorSchema);
    const rows = await tx.$queryRaw<
      {
        id: string;
        createdAt: string;
        cause: string;
        severity: string;
        status: string;
        ruleVersion: string;
      }[]
    >(Prisma.sql`
      SELECT a.id,a.cause,CASE WHEN a.cause IN ('MONITORING_UNAVAILABLE','MONITORING_STALE','MONITORING_DEGRADED','MONITORING_UNREVIEWED') THEN 'INFO' ELSE a.severity::text END AS severity,a.status,r.version AS "ruleVersion",
        to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
      FROM alerts a JOIN risk_rules r ON r.id=a.rule_id WHERE a.delivery_id=${id}::uuid
        ${c ? Prisma.sql`AND (a.created_at,a.id)<(${c.createdAt}::timestamptz,${c.id}::uuid)` : Prisma.empty}
      ORDER BY a.created_at DESC,a.id DESC LIMIT ${q.limit + 1}`);
    return paginated(rows, q.limit);
  });
}
export function resolve(
  p: Principal,
  id: string,
  b: z.output<typeof s.review>,
  trace: string,
) {
  return operation(p, ['ADMIN'], async (tx: Tx) => {
    const alert = await tx.alert.findUnique({ where: { id } });
    if (!alert) throw missing();
    const j = await lockedJob(tx, alert.delivery_id);
    const m = await enforceHold(tx, j, trace);
    if (m.cause === alert.cause)
      throw conflict('Blocking condition remains present.');
    const changed = await tx.alert.updateMany({
      where: { id, status: { not: 'RESOLVED' } },
      data: {
        status: 'RESOLVED',
        resolution_actor_id: p.id,
        resolution_at: new Date(),
        inspection: b.inspection,
        disposition: b.disposition,
      },
    });
    if (!changed.count) throw conflict();
    await event(tx, j, p.id, trace, 'alert-resolved', 'Reviewed alert ' + id);
    return { id, status: 'RESOLVED' };
  });
}

export function arrivalStatus(p: Principal, id: string) {
  return operation(p, ['VOLUNTEER'], async tx => {
    const job = await lockedJob(tx, id);
    if (job.volunteer_id !== p.id) throw denied();
    if (job.status === 'ASSIGNED' && headingRecorded(job)) return demoArrivalBypass() ? { phase: 'pickup' as const, status: 'confirm' as const, demoBypass: true } : arrivalForJob(tx, job, 'pickup');
    if (['PICKED_UP', 'IN_TRANSIT'].includes(job.status)) return demoArrivalBypass() ? { phase: 'dropoff' as const, status: 'confirm' as const, demoBypass: true } : arrivalForJob(tx, job, 'dropoff');
    throw conflict('Arrival is unavailable in the current delivery state.');
  });
}
