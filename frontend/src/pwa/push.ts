import { initializeApp, getApps } from 'firebase/app';
import { deleteToken, getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { accountClient } from '../auth/api';
import { lifecycle } from '../lib/lifecycle-diagnostics';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
export const pushConfigured = Object.values(firebaseConfig).every(Boolean) && !!import.meta.env.VITE_FIREBASE_VAPID_KEY;
let registration: Promise<ServiceWorkerRegistration> | undefined;
export function registerWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return undefined;
  return registration ??= navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(async worker => {
    lifecycle('worker-registered', { active: !!worker.active, waiting: !!worker.waiting, installing: !!worker.installing });
    if (import.meta.env.DEV) worker.addEventListener?.('updatefound', () => {
      lifecycle('worker-update-found');
      const installing = worker.installing;
      installing?.addEventListener('statechange', () => lifecycle('worker-state-change', { state: installing.state }));
    });
    await navigator.serviceWorker.ready;
    return worker;
  }).catch(error => { registration = undefined; throw error; });
}
async function messaging() {
  if (!pushConfigured || !await isSupported()) throw new Error('Push notifications are unavailable on this browser or installation.');
  return getMessaging(getApps()[0] ?? initializeApp(firebaseConfig));
}
let currentToken: string | undefined;
let enabling: Promise<void> | undefined;
let disabling = false;
let preference = false;
export function pushOptedIn() {
  try { return localStorage.getItem('foodguard-push-opt-in') === 'true'; } catch { return preference; }
}
function rememberPreference(enabled: boolean) {
  preference = enabled;
  try { if (enabled) localStorage.setItem('foodguard-push-opt-in', 'true'); else localStorage.removeItem('foodguard-push-opt-in'); } catch { /* Session-only preference when storage is disabled. */ }
}
async function registerPush(requestPermission: boolean) {
  if (!pushConfigured) throw new Error('Push notifications are not configured.');
  if (!('Notification' in window)) throw new Error('Notifications are unavailable in this browser.');
  if (requestPermission && Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') throw new Error('Allow notifications in browser settings to enable push updates.');
  const serviceWorkerRegistration = await registerWorker();
  if (!serviceWorkerRegistration) throw new Error('Push notifications require a supported secure browser.');
  const token = await getToken(await messaging(), { vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY, serviceWorkerRegistration });
  if (disabling) return;
  await accountClient.post('/notifications/devices', { token });
  currentToken = token;
  if (!disabling) rememberPreference(true);
}
export function enablePush(requestPermission = true) {
  if (disabling || (!requestPermission && !pushOptedIn())) return Promise.resolve();
  return enabling ??= registerPush(requestPermission).finally(() => { enabling = undefined; });
}
export async function disablePush() {
  disabling = true;
  rememberPreference(false);
  try {
    await enabling?.catch(() => {});
    if (!pushConfigured || !await isSupported()) return;
    const instance = await messaging();
    const worker = await registerWorker();
    const token = currentToken ?? (Notification.permission === 'granted' && worker ? await getToken(instance, { vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY, serviceWorkerRegistration: worker }) : undefined);
    // Revoke on the server before completing logout. Offline failure keeps logout retryable.
    if (token) {
      await accountClient.delete('/notifications/devices', { data: { token } });
      await deleteToken(instance);
    }
    currentToken = undefined;
  } finally { disabling = false; }
}
export async function listenPush(refresh: (payload: MessagePayload) => void) {
  if (!pushConfigured || !await isSupported()) return () => {};
  return onMessage(await messaging(), refresh);
}
