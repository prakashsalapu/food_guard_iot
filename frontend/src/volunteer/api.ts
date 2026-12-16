import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';
import { categories, units } from '../food/api';
import { queryClient } from '../lib/query-client';

export const terminal = ['DELIVERED', 'REJECTED', 'CANCELLED'] as const;
const status = z.enum([
  'AWAITING_CLAIM',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'HOLD',
  ...terminal,
]);
const base = z.object({
  id: z.uuid(),
  status,
  version: z.number(),
  quantity: z.string(),
  unit: z.enum(units),
  useBy: z.string(),
});
const job = base.extend({
  category: z.enum(categories),
  distanceM: z.number().nullable(),
  createdAt: z.string(),
});
const mode = z.enum(['SIMULATED', 'PHYSICAL']);
const detail = base.extend({
  category: job.shape.category.optional(),
  distanceM: job.shape.distanceM.optional(),
  donationId: z.uuid().optional(),
  volunteer: z.object({ displayName: z.string() }).nullish(),
  outcome: z
    .object({
      acceptedQuantity: z.string(),
      rejectedQuantity: z.string(),
      unit: z.enum(units),
      reason: z.string().nullable(),
      disposalOutcome: z.string().nullable(),
    })
    .nullish(),
  pickupAt: z.string().nullish(),
  completedAt: z.string().nullish(),
  pickupAddress: z.string().optional(),
  dropoffAddress: z.string().nullish(),
  pickupLat: z.number().optional(),
  pickupLng: z.number().optional(),
  dropoffLat: z.number().optional(),
  dropoffLng: z.number().optional(),
  donorContact: z.string().nullish(),
  recipientContact: z.string().nullish(),
  volunteerContact: z.string().nullish(),
  timeline: z.array(z.object({ id: z.string(), to_state: z.string().nullable(), timestamp: z.string() })).optional(),
  mode: mode.nullish(),
  assignment: z
    .object({
      mode,
      code: z.string().optional(),
      enabled: z.boolean(),
      startAt: z.string(),
      endAt: z.string().nullable(),
    })
    .nullish(),
  latestCaptureAt: z.string().nullish(),
  quality: z.string().nullish(),
  risk: z.string().optional(),
  permittedActions: z.array(z.string()),
});
const location = pointSchema.extend({
  id: z.uuid(),
  capturedAt: z.string(),
  accuracyM: z.number(),
  stale: z.boolean(),
});
const alert = z.object({
  id: z.uuid(),
  createdAt: z.string(),
  cause: z.string(),
  status: z.string(),
  severity: z.string(),
  ruleVersion: z.string(),
});
export type Job = z.infer<typeof job>;
export type Delivery = z.infer<typeof detail>;
type Filters = {
  view: 'nearby' | 'active' | 'history';
  status?: z.infer<typeof status>;
  radiusM?: number;
};
const root = ['private', 'volunteer'] as const;
export const keys = {
  root,
  list: (filters: Filters) => [...root, 'list', filters] as const,
  detail: (id: string) => [...root, 'detail', id] as const,
  alerts: (id: string) => [...root, 'alerts', id] as const,
  location: (id: string) => [...root, 'location', id] as const,
  pair: (id: string) => ['private', 'volunteer-pair', id] as const,
};
const path = (id: string) => '/deliveries/' + encodeURIComponent(id);
async function page<T>(url: string, schema: z.ZodType<T>, params: object) {
  return z
    .object({ data: z.array(schema), nextCursor: z.string().nullable() })
    .parse((await accountClient.get(url, { params })).data);
}
async function get<T>(url: string, schema: z.ZodType<T>) {
  return schema.parse((await accountClient.get(url)).data.data);
}
export const deliveryApi = {
  list: (filters: Filters, cursor?: string, limit = 12) =>
    page('/deliveries', job, { ...filters, cursor, limit }),
  detail: (id: string) => get(path(id), detail),
  alerts: (id: string, cursor?: string) =>
    page(path(id) + '/alerts', alert, { cursor, limit: 12 }),
  latest: (id: string) => get(path(id) + '/location', location.nullable()),
  availability: (available: boolean) =>
    accountClient.patch('/volunteers/me/availability', { available }),
  pair: async (id: string, code: string) =>
    z
      .object({ assignmentId: z.uuid(), deviceId: z.uuid() })
      .parse(
        (await accountClient.post(path(id) + '/device-assignment', { code }))
          .data.data,
      ),
  unpair: (id: string) => accountClient.delete(path(id) + '/device-assignment'),
  receiptCode: (id: string) =>
    accountClient.post(path(id) + '/receipt-code', {}),
  handover: (
    id: string,
    action: 'receipt' | 'reject',
    key: string,
    body: { inspection: string; quantity: string; unit: Delivery['unit'] } & (
      { otp: string } | { reason: string; disposalOutcome: string }
    ),
  ) =>
    accountClient.post(path(id) + '/' + action, body, {
      headers: { 'Idempotency-Key': key },
    }),
  command: (
    id: string,
    action: 'claim' | 'pickup' | 'hold' | 'release',
    key: string,
    reason?: string,
  ) =>
    accountClient.post(
      path(id) + '/' + action,
      action === 'pickup'
        ? {
            checklist: { identityChecked: true, packagingInspected: true },
            packagingCondition: 'INTACT',
          }
        : reason === undefined
          ? {}
          : { reason },
      { headers: { 'Idempotency-Key': key } },
    ),
  location: async (
    id: string,
    position: GeolocationPosition,
    signal: AbortSignal,
  ) =>
    z.object({ id: z.uuid(), capturedAt: z.string() }).parse(
      (
        await accountClient.post(
          path(id) + '/location',
          {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracyM: position.coords.accuracy,
            capturedAt: new Date(position.timestamp).toISOString(),
            consent: true,
          },
          { signal },
        )
      ).data.data,
    ),
};
export const refreshDeliveries = () =>
  queryClient.invalidateQueries({ queryKey: root });
export async function completedCount() {
  let count = 0;
  let cursor: string | undefined;
  do {
    const page = await deliveryApi.list(
      { view: 'history', status: 'DELIVERED' },
      cursor,
      100,
    );
    count += page.data.length;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return count;
}
