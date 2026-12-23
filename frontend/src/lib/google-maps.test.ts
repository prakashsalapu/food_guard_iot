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
