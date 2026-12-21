import { afterEach, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ getToken: vi.fn(async () => 'synthetic-browser-token'), deleteToken: vi.fn(async () => true), supported: vi.fn(async () => true) }));
const client = vi.hoisted(() => ({ post: vi.fn(async () => ({})), delete: vi.fn(async () => ({})) }));
vi.mock('firebase/app', () => ({ getApps: () => [{}], initializeApp: vi.fn() }));
vi.mock('firebase/messaging', () => ({ getToken: sdk.getToken, deleteToken: sdk.deleteToken, isSupported: sdk.supported, getMessaging: () => ({}), onMessage: () => () => {} }));
vi.mock('../auth/api', () => ({ accountClient: client }));
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); localStorage.clear(); });
async function load() {
  vi.resetModules();
  for (const name of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID', 'VAPID_KEY']) vi.stubEnv('VITE_FIREBASE_' + name, 'synthetic-config');
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: vi.fn(async () => ({})), ready: Promise.resolve({}) } });
  Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted', requestPermission: vi.fn(async () => 'granted') } });
  return import('./push');
}
it('explicit disable and logout remove the authenticated token and do not re-enable on focus', async () => {
  const push = await load();
  await push.enablePush();
  expect(client.post).toHaveBeenCalledWith('/notifications/devices', { token: 'synthetic-browser-token' });
  expect(push.pushOptedIn()).toBe(true);
  await push.disablePush();
  expect(client.delete).toHaveBeenCalledWith('/notifications/devices', { data: { token: 'synthetic-browser-token' } });
  expect(sdk.deleteToken).toHaveBeenCalled(); expect(push.pushOptedIn()).toBe(false);
  client.post.mockClear(); await push.enablePush(false); expect(client.post).not.toHaveBeenCalled();
});
it('denied notification permission never registers a device', async () => {
  const push = await load();
  Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'denied', requestPermission: vi.fn() } });
  client.post.mockClear(); await expect(push.enablePush()).rejects.toThrow('Allow notifications');
  expect(client.post).not.toHaveBeenCalled();
});
it('does not ask Firebase to delete a token when notification permission was never granted', async () => {
  const push = await load();
  Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'default' } });
  sdk.getToken.mockClear(); sdk.deleteToken.mockClear(); client.delete.mockClear();
  await push.disablePush();
  expect(sdk.getToken).not.toHaveBeenCalled();
  expect(sdk.deleteToken).not.toHaveBeenCalled();
  expect(client.delete).not.toHaveBeenCalled();
});
