import { afterEach, expect, it, vi } from 'vitest';

vi.mock('firebase/app', () => ({ initializeApp: vi.fn() }));
vi.mock('firebase/messaging/sw', () => ({ getMessaging: vi.fn(), onBackgroundMessage: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('focuses an existing notification target without reloading it', async () => {
  const listeners = new Map<string, (event: { notification: { data: { path: string }; close: () => void }; stopImmediatePropagation: () => void; waitUntil: (promise: Promise<void>) => void }) => void>();
  const existing = { url: 'https://foodguard.example/volunteer/delivery?id=123', navigate: vi.fn(), focus: vi.fn() };
  vi.stubGlobal('self', {
    location: { origin: 'https://foodguard.example' },
    addEventListener: (name: string, listener: typeof listeners extends Map<string, infer T> ? T : never) => listeners.set(name, listener),
    clients: { matchAll: vi.fn().mockResolvedValue([existing]) },
  });
  vi.stubGlobal('__FIREBASE_CONFIG__', { missing: '' });
  await import('./sw');
  let task: Promise<void> | undefined;
  listeners.get('notificationclick')!({ notification: { data: { path: '/volunteer/delivery?id=123' }, close: vi.fn() }, stopImmediatePropagation: vi.fn(), waitUntil: promise => { task = promise; } });
  await task;
  expect(existing.focus).toHaveBeenCalledOnce();
  expect(existing.navigate).not.toHaveBeenCalled();
});
