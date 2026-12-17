import { afterEach, expect, it, vi } from 'vitest';
import { requestLocation } from './PermissionOnboarding';
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it('requests high accuracy location', async () => {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  const getCurrentPosition = vi.fn((success: PositionCallback) => success({} as GeolocationPosition));
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  await expect(requestLocation()).resolves.toBe('Location access granted.');
  expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: true }));
});
it('reports denied and unsupported location', async () => {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (_success: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1 } as GeolocationPositionError) } });
  await expect(requestLocation()).resolves.toContain('denied or dismissed');
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
  await expect(requestLocation()).resolves.toContain('unavailable');
});
