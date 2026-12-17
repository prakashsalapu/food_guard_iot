import { afterEach, expect, it } from 'vitest';
import { queryClient } from '../lib/query-client';
import { applyPickupConfirmation, keys, type Delivery } from './api';
const id = '6e2c9e8c-5c7b-4cb4-9299-1dc513aa4cf9';
const previous: Delivery = { id, status: 'ASSIGNED', progressStatus: 'HEADING_TO_PICKUP', version: 2, quantity: '2', unit: 'KG', useBy: '2030-01-01T00:00:00Z', pickupAt: null, iotRequired: false, permittedActions: ['pickup', 'release'], progress: { current: 'HEADING_TO_PICKUP', phase: 'HEADING_TO_PICKUP', label: 'Heading to Pickup', timestamp: null, steps: [], events: [] } };
afterEach(() => queryClient.clear());
it('uses committed pickup state immediately without retaining heading actions or invented pickup times', async () => {
  queryClient.setQueryData(keys.detail(id), previous);
  await applyPickupConfirmation(id, { id, status: 'PICKED_UP', version: 3 });
  const result = queryClient.getQueryData<Delivery>(keys.detail(id))!;
  expect(result.status).toBe('PICKED_UP'); expect(result.version).toBe(3);
  expect(result.progressStatus).toBeUndefined(); expect(result.progress).toBeUndefined();
  expect(result.permittedActions).toEqual([]); expect(result.pickupAt).toBeNull();
});
it('an old heading response cannot overwrite confirmed pickup', async () => {
  queryClient.setQueryData(keys.detail(id), previous);
  let finish!: (data: Delivery) => void;
  const pending = queryClient.fetchQuery({ queryKey: keys.detail(id), staleTime: 0, queryFn: () => new Promise<Delivery>(resolve => { finish = resolve; }) }).catch(() => undefined);
  await applyPickupConfirmation(id, { id, status: 'PICKED_UP', version: 3 });
  finish(previous); await pending;
  expect(queryClient.getQueryData<Delivery>(keys.detail(id))?.status).toBe('PICKED_UP');
});
it('never rolls back a newer safety hold or updates another delivery', async () => {
  const held = { ...previous, status: 'HOLD' as const, version: 4 };
  queryClient.setQueryData(keys.detail(id), held);
  await applyPickupConfirmation(id, { id, status: 'PICKED_UP', version: 3 });
  expect(queryClient.getQueryData(keys.detail(id))).toEqual(held);
  await applyPickupConfirmation(id, { id: '11111111-1111-4111-8111-111111111111', status: 'PICKED_UP', version: 5 });
  expect(queryClient.getQueryData(keys.detail(id))).toEqual(held);
});
