import { afterEach, expect, it, vi } from 'vitest';
import { accountClient } from '../auth/api';
import { deliveryApi } from './api';

afterEach(() => vi.restoreAllMocks());
it('parses the exact public GPS response and preserves unavailable GPS as null', async () => {
  const point = { id: '00000000-0000-4000-8000-000000000001', lat: 12, lng: 77, capturedAt: '2026-12-19T10:00:00Z', accuracyM: 5, stale: false };
  const get = vi.spyOn(accountClient, 'get').mockResolvedValueOnce({ data: { data: point } }).mockResolvedValueOnce({ data: { data: null } });
  expect(await deliveryApi.latest('delivery-a')).toEqual(point);
  expect(await deliveryApi.latest('delivery-b')).toBeNull();
  expect(get.mock.calls.map(call => call[0])).toEqual(['/deliveries/delivery-a/location', '/deliveries/delivery-b/location']);
});
