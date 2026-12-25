import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';
import { categories, units } from '../food/api';
import { queryClient } from '../lib/query-client';

export const terminal = ['DELIVERED', 'REJECTED', 'CANCELLED'] as const;
const dashboardSummary = z.object({ active: z.number(), activeRequests: z.number(), completed: z.number(),
  categories: z.array(z.object({ category: z.string(), count: z.number() })),
  activity: z.array(z.object({ name: z.string(), pickups: z.number(), deliveries: z.number() })),
});
export const progressSchema = z.object({
  current: z.string(), phase: z.string(), label: z.string(), timestamp: z.string().nullable(),
  steps: z.array(z.object({ id: z.string(), label: z.string(), state: z.enum(['completed', 'active', 'pending', 'blocked']), timestamp: z.string().nullable() })),
  events: z.array(z.object({ state: z.string(), timestamp: z.string().nullable() })),
});
const status = z.enum([
  'AWAITING_CLAIM',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'HOLD',
  ...terminal,
]);
const base = z.object({
  progress: progressSchema.optional(),
  id: z.uuid(),
  status,
  version: z.number(),
  description: z.string().optional(),
  foodTags: z.array(z.string()).optional(),
  preparedAt: z.string().optional(),
  photoId: z.uuid().nullish(),
  quantity: z.string(),
  unit: z.enum(units),
  useBy: z.string(),
  availability: z.enum(['ALREADY_ASSIGNED', 'EXPIRED', 'CANCELLED', 'UNAVAILABLE']).optional(),
});
const job = base.extend({
  progressStatus: z.string().optional(),
  category: z.enum(categories),
  distanceM: z.number().nullable(),
  createdAt: z.string(),
  photoId: z.uuid().nullish(),
  donorName: z.string().nullish(),
  volunteerName: z.string().nullish(),
});
const mode = z.enum(['SIMULATED', 'PHYSICAL']);
const detail = base.extend({
  progressStatus: z.string().optional(),
  holdReason: z.string().nullish(),
  category: job.shape.category.optional(),
  distanceM: job.shape.distanceM.optional(),
  donationId: z.uuid().optional(),
  volunteer: z.object({ displayName: z.string().nullable() }).nullish(),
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
  donorName: z.string().nullish(),
  recipientName: z.string().nullish(),
  donorContact: z.string().nullish(),
  recipientContact: z.string().nullish(),
  volunteerContact: z.string().nullish(),
  timeline: z.array(z.object({ id: z.string(), to_state: z.string().nullable(), timestamp: z.string() })).optional(),
  iotRequired: z.boolean().default(true),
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
  monitoringAvailability: z.string().nullish(),
  latestCaptureAt: z.string().nullish(),
  quality: z.string().nullish(),
  risk: z.string().optional(),
  permittedActions: z.array(z.string()),
});
export const locationSchema = pointSchema.extend({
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
  view: 'nearby' | 'active' | 'history' | 'tracking' | 'review';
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
// A committed pickup acknowledgement must supersede an older in-flight heading
// response, without inventing timestamps/actions or overwriting newer holds.
export async function applyPickupConfirmation(id: string, result: unknown) {
  const parsed = z.object({ id: z.uuid(), status: z.literal('PICKED_UP'), version: z.number().int().nonnegative() }).safeParse(result);
  if (!parsed.success || parsed.data.id !== id) return;
  const ack = parsed.data;
  const current = queryClient.getQueryData<Delivery>(keys.detail(id));
  if (!current || current.version > ack.version || (current.version === ack.version && current.status === 'PICKED_UP')) return;
  await queryClient.cancelQueries({ queryKey: keys.detail(id), exact: true });
  queryClient.setQueryData<Delivery>(keys.detail(id), previous => {
    if (!previous || previous.version > ack.version || (previous.version === ack.version && previous.status === 'PICKED_UP')) return previous;
    return { ...previous, status: ack.status, version: ack.version, progress: undefined, progressStatus: undefined, permittedActions: [] };
  });
}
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
  summary: async () => dashboardSummary.parse((await accountClient.get('/deliveries/summary')).data.data),
  list: (filters: Filters, cursor?: string, limit = 12) =>
    page('/deliveries', job, { ...filters, cursor, limit }),
  detail: (id: string) => get(path(id), detail),
  alerts: (id: string, cursor?: string) =>
    page(path(id) + '/alerts', alert, { cursor, limit: 12 }),
  latest: (id: string) => get(path(id) + '/location', locationSchema.nullable()),
  arrival: (id: string) => get(path(id) + '/arrival', z.object({ phase: z.enum(['pickup', 'dropoff']), status: z.enum(['arrived', 'confirm', 'away', 'unavailable']), distanceM: z.number().optional(), accuracyM: z.number().optional() })),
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
  receiptCode: (id: string, confirmation: { manualSafetyConfirmed: true; inspection?: string }) =>
    accountClient.post(path(id) + '/receipt-code', confirmation),
  manualResume: (id: string, key: string, inspection: string) =>
    accountClient.post(path(id) + '/manual-resume', { manualSafetyConfirmed: true, inspection }, { headers: { 'Idempotency-Key': key } }),
  resume: (id: string, key: string, body: { inspection: string; disposition: string }) =>
    accountClient.post(path(id) + '/resume', body, { headers: { 'Idempotency-Key': key } }),
  handover: (
    id: string,
    action: 'volunteer-receipt' | 'reject',
    key: string,
    body: { otp: string; arrivalConfirmed?: true } | { inspection: string; quantity: string; unit: Delivery['unit']; reason: string; disposalOutcome: string },
  ) =>
    accountClient.post(path(id) + '/' + action, body, {
      headers: { 'Idempotency-Key': key },
    }),
  command: (
    id: string,
    action: 'claim' | 'heading' | 'transit' | 'pickup' | 'hold' | 'release',
    key: string,
    reason?: string,
    manualSafetyConfirmed?: boolean,
    arrivalConfirmed?: boolean,
  ) =>
    accountClient.post(
      path(id) + '/' + action,
      action === 'pickup'
        ? {
            checklist: { identityChecked: true, packagingInspected: true },
            packagingCondition: 'INTACT',
            ...(manualSafetyConfirmed ? { manualSafetyConfirmed } : {}),
            ...(arrivalConfirmed ? { arrivalConfirmed: true } : {}),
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
  return (await queryClient.fetchQuery({ queryKey: [...root, 'summary'], queryFn: deliveryApi.summary, staleTime: 15000 })).completed;
}
