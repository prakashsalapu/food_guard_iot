import { z } from 'zod';
import { accountClient } from '../auth/api';
import { queryClient } from '../lib/query-client';
import { refreshDeliveries } from '../volunteer/api';

export const modes = ['PHYSICAL', 'SIMULATED'] as const;
const mode = z.enum(modes);
const active = z.object({
  id: z.uuid(),
  deliveryId: z.uuid(),
  startAt: z.string(),
});
const device = z.object({
  id: z.uuid(),
  code: z.string(),
  mode,
  enabled: z.boolean(),
  adcMax: z.number(),
  lastSeenAt: z.string().nullable(),
  activeAssignment: active.nullable(),
});
const assignment = active.extend({ endAt: z.string().nullable() });
export type Device = z.infer<typeof device>;
export type DeviceFilters = {
  search?: string;
  mode?: z.infer<typeof mode>;
  enabled?: 'true' | 'false';
};
export const registry = ['private', 'device-registry'] as const;
const devicePath = (id: string) => '/admin/devices/' + encodeURIComponent(id);
async function page<T>(path: string, schema: z.ZodType<T>, params: object) {
  return z
    .object({ data: z.array(schema), nextCursor: z.string().nullable() })
    .parse((await accountClient.get(path, { params })).data);
}
export const devices = {
  list: (filters: DeviceFilters, cursor?: string) =>
    page('/admin/devices', device, { ...filters, cursor, limit: 12 }),
  detail: async (id: string) =>
    device.parse((await accountClient.get(devicePath(id))).data.data),
  history: (id: string, cursor?: string) =>
    page(devicePath(id) + '/assignments', assignment, { cursor, limit: 12 }),
  register: (input: {
    code: string;
    mode: Device['mode'];
    credentialRef: string;
    adcMax: number;
  }) => accountClient.post('/admin/devices', input),
  toggle: (id: string, enabled: boolean, reason: string) =>
    accountClient.patch(devicePath(id), { enabled, reason }),
  release: (deliveryId: string, assignmentId: string) =>
    accountClient.delete(
      '/deliveries/' + encodeURIComponent(deliveryId) + '/device-assignment',
      { params: { assignmentId } },
    ),
};
export const refreshRegistry = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: registry }),
    refreshDeliveries(),
  ]);
