import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { DevicePanel } from './Delivery';
import { deliveryApi, keys, type Delivery } from './api';
import { queryClient } from '../lib/query-client';

const id = 'delivery-1';
const delivery = { id, status: 'ASSIGNED', quantity: '1', unit: 'KG', useBy: '2026-12-23T10:00:00Z', permittedActions: ['pickup'], assignment: null } as unknown as Delivery;
afterEach(() => { cleanup(); queryClient.clear(); vi.restoreAllMocks(); });

it('keeps the pairing observer quiet and disabled during repeated renders and invalidation, while retaining a real authenticated read', async () => {
  const detail = vi.spyOn(deliveryApi, 'detail').mockResolvedValue({ ...delivery, assignment: { code: 'sensor', mode: 'PHYSICAL', enabled: true, startAt: '2026-12-22T10:00:00Z', endAt: null } });
  const errors = vi.spyOn(console, 'error');
  const content = () => <QueryClientProvider client={queryClient}><DevicePanel delivery={delivery} /></QueryClientProvider>;
  const view = render(content());
  for (let i = 0; i < 30; i++) view.rerender(content());
  await act(async () => { await queryClient.invalidateQueries({ queryKey: ['private'] }); });
  expect(detail).not.toHaveBeenCalled();
  expect(errors.mock.calls.filter(args => String(args[0]).includes('No queryFn'))).toHaveLength(0);
  const entry = queryClient.getQueryCache().find({ queryKey: keys.pair(id), exact: true });
  expect(entry).toBeDefined();
  await act(async () => { await entry!.fetch(); });
  expect(detail).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryData(keys.pair(id))).toEqual({ code: 'sensor' });
});

it('keeps the device identifier returned by pairing and removes it on unpair', async () => {
  vi.spyOn(deliveryApi, 'pair').mockResolvedValue({ assignmentId: 'assignment', deviceId: 'device-id' });
  vi.spyOn(deliveryApi, 'unpair').mockResolvedValue({} as never);
  const view = render(<QueryClientProvider client={queryClient}><DevicePanel delivery={delivery} /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Device code'), { target: { value: 'sensor' } });
  fireEvent.click(screen.getByRole('button', { name: 'Pair device' }));
  await waitFor(() => expect(queryClient.getQueryData(keys.pair(id))).toEqual({ assignmentId: 'assignment', deviceId: 'device-id', code: 'sensor' }));
  const paired = { ...delivery, assignment: { code: 'sensor', mode: 'PHYSICAL' as const, enabled: true, startAt: '2026-12-22T10:00:00Z', endAt: null } };
  view.rerender(<QueryClientProvider client={queryClient}><DevicePanel delivery={paired} /></QueryClientProvider>);
  expect(screen.getByText('device-id')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Unpair device' }));
  await waitFor(() => expect(queryClient.getQueryData(keys.pair(id))).toBeUndefined());
});
