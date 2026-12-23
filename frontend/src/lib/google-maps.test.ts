import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  document.querySelectorAll('script[src^="https://maps.googleapis.com/maps/api/js"]').forEach(script => script.remove());
  delete (window as typeof window & { foodguardMapsReady?: () => void }).foodguardMapsReady;
  delete (window as typeof window & { gm_authFailure?: () => void }).gm_authFailure;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('shares one SDK load between concurrent callers using the configured browser key', async () => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-browser-key');
  vi.stubGlobal('google', undefined);
  const { loadGoogleMaps } = await import('./google-maps');
  const first = loadGoogleMaps();
  const second = loadGoogleMaps();
  expect(first).toBe(second);
  const scripts = document.querySelectorAll<HTMLScriptElement>('script[src^="https://maps.googleapis.com/maps/api/js"]');
  expect(scripts).toHaveLength(1);
  expect(new URL(scripts[0]!.src).searchParams.get('key')).toBe('test-browser-key');
  const maps = { importLibrary: vi.fn() };
  vi.stubGlobal('google', { maps });
  (window as typeof window & { foodguardMapsReady: () => void }).foodguardMapsReady();
  await expect(first).resolves.toBe(maps);
  await expect(second).resolves.toBe(maps);
});

it('reuses an already loaded Google Maps SDK', async () => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-browser-key');
  const maps = { importLibrary: vi.fn() };
  vi.stubGlobal('google', { maps });
  const { loadGoogleMaps } = await import('./google-maps');
  await expect(loadGoogleMaps()).resolves.toBe(maps);
  expect(document.querySelectorAll('script[src^="https://maps.googleapis.com/maps/api/js"]')).toHaveLength(0);
});


it('requests the default tilt only once vector rendering is available', async () => {
  const { applyVectorTiltWhenReady } = await import('./google-maps');
  let renderingType = 'RASTER';
  let zoom = 15;
  const listeners: Record<string, () => void> = {};
  const moveCamera = vi.fn();
  const map = { getRenderingType: () => renderingType, getZoom: () => zoom, moveCamera, addListener: (name: string, listener: () => void) => { listeners[name] = listener; } } as unknown as google.maps.Map;
  applyVectorTiltWhenReady(map);
  expect(moveCamera).not.toHaveBeenCalled();
  zoom = 16;
  listeners.tilesloaded();
  expect(moveCamera).not.toHaveBeenCalled();
  zoom = 15;
  renderingType = 'VECTOR';
  listeners.renderingtype_changed();
  expect(moveCamera).not.toHaveBeenCalled();
  zoom = 16;
  listeners.zoom_changed();
  listeners.renderingtype_changed();
  expect(moveCamera).toHaveBeenCalledOnce();
  expect(moveCamera).toHaveBeenCalledWith({ tilt: 45 });
});
