import type { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import type { Principal } from '../auth/middleware.js';
import { env } from '../config/env.js';
import { pack, unpack, paging } from '../allocation/schemas.js';
import { cursorSchema } from '../donations/schemas.js';
import {
  conflict,
  denied,
  endPair,
  event,
  lockedJob,
  missing,
  now,
  operation,
  paginated,
  uuidCursor,
} from './repository.js';
import { enforceHold } from './monitoring.js';
import type * as s from './schemas.js';
const select = {
  id: true,
  code: true,
  enabled: true,
  mode: true,
  adc_max: true,
  last_seen_at: true,
} as const;
function metadata(d: {
  id: string;
  code: string;
  enabled: boolean;
  mode: string;
  adc_max: number;
  last_seen_at: Date | null;
}) {
  return {
    id: d.id,
    code: d.code,
    enabled: d.enabled,
    mode: d.mode,
    adcMax: d.adc_max,
    lastSeenAt: d.last_seen_at,
  };
}
export function register(
  p: Principal,
  input: z.output<typeof s.device>,
  trace: string,
) {
  return operation(p, ['ADMIN'], async (tx) => {
    if (input.mode !== env.DEVICE_ENVIRONMENT)
      throw conflict('Device mode differs from this environment.');
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO iot_devices(code,mode,credential_ref,adc_max) VALUES
      (${input.code},${input.mode}::"DeviceMode",${input.credentialRef},${input.adcMax}) ON CONFLICT(code) DO NOTHING RETURNING id`;
    if (!rows[0]) throw conflict('Device code already registered.');
    await tx.auditLog.create({
      data: {
        actor_id: p.id,
        entity_type: 'IOT_DEVICE',
        entity_id: rows[0].id,
        reason: 'Device registered.',
        request_id: trace,
      },
    });
    return metadata(
      await tx.iotDevice.findUniqueOrThrow({
        where: { id: rows[0].id },
        select,
      }),
    );
  });
}
const registrySelect = {
  ...select,
  assignments: {
    where: { end_at: null },
    select: { id: true, delivery_id: true, start_at: true },
    take: 1,
  },
} as const;
type RegistryDevice = Prisma.IotDeviceGetPayload<{
  select: typeof registrySelect;
}>;
function registryMetadata(d: RegistryDevice) {
  const assignment = d.assignments[0];
  return {
    ...metadata(d),
    activeAssignment: assignment
      ? {
          id: assignment.id,
          deliveryId: assignment.delivery_id,
          startAt: assignment.start_at,
        }
      : null,
  };
}
export function devices(p: Principal, q: z.output<typeof s.deviceList>) {
  return operation(p, ['ADMIN'], async (tx) => {
    const c = unpack(q.cursor, uuidCursor);
    const rows = await tx.iotDevice.findMany({
      select: registrySelect,
      where: {
        id: c ? { gt: c.id } : undefined,
        mode: q.mode,
        enabled: q.enabled === undefined ? undefined : q.enabled === 'true',
        ...(q.search
          ? {
              OR: [
                {
                  code: {
                    contains: q.search.replaceAll('_', '\\_'),
                    mode: 'insensitive',
                  },
                },
                ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                  q.search,
                )
                  ? [{ id: q.search }]
                  : []),
              ],
            }
          : {}),
      },
      orderBy: { id: 'asc' },
      take: q.limit + 1,
    });
    const data = rows.slice(0, q.limit).map(registryMetadata);
    return {
      data,
      nextCursor: rows.length > q.limit ? pack({ id: data.at(-1)!.id }) : null,
    };
  });
}
export function device(p: Principal, id: string) {
  return operation(p, ['ADMIN'], async (tx) => {
    const row = await tx.iotDevice.findUnique({
      where: { id },
      select: registrySelect,
    });
    if (!row) throw missing();
    return registryMetadata(row);
  });
}
export function toggle(
  p: Principal,
  id: string,
  input: z.output<typeof s.toggle>,
  trace: string,
) {
  return operation(p, ['ADMIN'], async (tx) => {
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM iot_devices WHERE id=${id}::uuid FOR UPDATE`;
    if (!locked.length) throw missing();
    const updated = await tx.iotDevice.update({
      where: { id },
      data: { enabled: input.enabled },
      select,
    });
    await tx.auditLog.create({
      data: {
        actor_id: p.id,
        entity_type: 'IOT_DEVICE',
        entity_id: id,
        to_state: input.enabled ? 'ENABLED' : 'DISABLED',
        reason: input.reason,
        request_id: trace,
      },
    });
    const pair = await tx.deviceAssignment.findFirst({
      where: { device_id: id, end_at: null },
    });
    if (!input.enabled && pair)
      await enforceHold(tx, await lockedJob(tx, pair.delivery_id), trace);
    return metadata(updated);
  });
}
export function assignments(
  p: Principal,
  id: string,
  q: z.output<typeof paging>,
) {
  return operation(p, ['ADMIN'], async (tx) => {
    if (
      !(await tx.iotDevice.findUnique({ where: { id }, select: { id: true } }))
    )
      throw missing();
    const c = unpack(q.cursor, cursorSchema);
    const rows = await tx.$queryRaw<
      {
        id: string;
        deliveryId: string;
        startAt: Date;
        endAt: Date | null;
        createdAt: string;
      }[]
    >(Prisma.sql`
      SELECT id,delivery_id AS "deliveryId",start_at AS "startAt",end_at AS "endAt",
      to_char(start_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
      FROM device_assignments WHERE device_id=${id}::uuid
      ${c ? Prisma.sql`AND (start_at,id)<(${c.createdAt}::timestamptz,${c.id}::uuid)` : Prisma.empty}
      ORDER BY start_at DESC,id DESC LIMIT ${q.limit + 1}`);
    return paginated(rows, q.limit);
  });
}
export function pair(
  p: Principal,
  id: string,
  code: string | null,
  trace: string,
  assignmentId?: string,
) {
  return operation(
    p,
    code ? ['VOLUNTEER'] : ['VOLUNTEER', 'ADMIN'],
    async (tx) => {
      const j = await lockedJob(tx, id);
      if (p.role !== 'ADMIN' && j.volunteer_id !== p.id) throw denied();
      if (
        j.status !== 'ASSIGNED' ||
        j.donation.status !== 'RESERVED' ||
        j.request.status !== 'ACCEPTED' ||
        j.donation.use_by <= (await now(tx))
      )
        throw conflict();
      if (code === null) {
        if (
          assignmentId &&
          !(await tx.deviceAssignment.findFirst({
            where: { id: assignmentId, delivery_id: id, end_at: null },
            select: { id: true },
          }))
        )
          throw conflict('Device assignment has changed.');
        if (!(await endPair(tx, id))) throw conflict('No active pairing.');
        await event(
          tx,
          j,
          p.id,
          trace,
          'device-status',
          'Device pairing released.',
        );
        return null;
      }
      const [d] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM iot_devices WHERE code=${code} AND enabled
      AND mode::text=${env.DEVICE_ENVIRONMENT} FOR UPDATE`;
      if (!d) throw conflict('Device unavailable.');
      const [a] = await tx.$queryRaw<
        { assignmentId: string; deviceId: string }[]
      >`INSERT INTO device_assignments(device_id,delivery_id,start_at)
      SELECT ${d.id}::uuid,${id}::uuid,clock_timestamp() WHERE NOT EXISTS
      (SELECT 1 FROM device_assignments WHERE (delivery_id=${id}::uuid OR device_id=${d.id}::uuid) AND end_at IS NULL)
      RETURNING id AS "assignmentId",device_id AS "deviceId"`;
      if (!a) throw conflict('Device or delivery already paired.');
      await event(tx, j, p.id, trace, 'device-status', 'Device paired.');
      return a;
    },
  );
}
