import { afterEach, expect, it, vi } from 'vitest';
import { lifecycle } from './lifecycle-diagnostics';

afterEach(() => { localStorage.removeItem('foodguard-dev-lifecycle'); vi.unstubAllEnvs(); });

it('keeps bounded development history across module reloads', async () => {
  localStorage.removeItem('foodguard-dev-lifecycle');
  for (let i = 0; i < 505; i++) lifecycle('focus');
  vi.resetModules();
  const reloaded = await import('./lifecycle-diagnostics');
  reloaded.lifecycle('document-start', { navigation: 'reload', discarded: false });
  const entries = JSON.parse(localStorage.getItem('foodguard-dev-lifecycle')!);
  expect(entries).toHaveLength(500);
  expect(entries.at(-1)).toMatchObject({ event: 'document-start', detail: { navigation: 'reload', discarded: false } });
  expect(entries[0].tab).toBe(entries.at(-1).tab);
  expect(entries[0].document).not.toBe(entries.at(-1).document);
});

it('does not write diagnostics in production', () => {
  localStorage.removeItem('foodguard-dev-lifecycle');
  vi.stubEnv('DEV', false);
  lifecycle('focus');
  expect(localStorage.getItem('foodguard-dev-lifecycle')).toBeNull();
});
