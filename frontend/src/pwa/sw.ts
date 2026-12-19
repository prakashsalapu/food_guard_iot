/// <reference lib="webworker" />
import { initializeApp } from 'firebase/app';
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw';

declare const __FIREBASE_CONFIG__: Record<string, string>;
const worker = self as unknown as ServiceWorkerGlobalScope;
worker.addEventListener('install', event => event.waitUntil(worker.skipWaiting()));
worker.addEventListener('activate', event => event.waitUntil((async () => {
  // FoodGuard deliberately has no persistent response cache. Remove only our old caches.
  for (const key of await caches.keys()) if (/^(foodguard|fg-pwa)-/.test(key)) await caches.delete(key);
  await worker.clients.claim();
})()));
worker.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // Manifest metadata must follow the deployment, including older versioned URLs.
  // Never serve an application shell or cached HTML in place of the manifest.
  if (url.origin === worker.location.origin && url.pathname === '/manifest.webmanifest') {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }
  if (event.request.mode !== 'navigate' || url.origin !== worker.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request, { cache: 'no-store' }).catch(() => new Response(
    '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#15552f"><title>FoodGuard offline</title><body style="background:#faf8ef;color:#15552f;font:18px system-ui;padding:24px"><h1>FoodGuard</h1><p>You are offline. Reconnect to view your account and make changes.</p><button onclick="location.reload()">Try again</button></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )));
});
// Register our click handler before Firebase so all paths stay on this origin.
worker.addEventListener('notificationclick', event => {
  event.notification.close();
  event.stopImmediatePropagation();
  event.waitUntil((async () => {
    const value = event.notification.data?.path;
    const target = new URL(typeof value === 'string' ? value : '/', worker.location.origin);
    if (target.origin !== worker.location.origin || !/^\/(donor|orphanage|volunteer|admin)(\/|$)/.test(target.pathname)) return;
    const clients = await worker.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = clients.find(client => new URL(client.url).origin === target.origin);
    if (existing) { await existing.navigate(target.href); await existing.focus(); }
    else await worker.clients.openWindow(target.href);
  })());
});
if (Object.values(__FIREBASE_CONFIG__).every(Boolean)) {
  onBackgroundMessage(getMessaging(initializeApp(__FIREBASE_CONFIG__)), async payload => {
    const id = payload.data?.eventId;
    if (!id) return;
    // IndexedDB records event IDs only, never tokens, notification bodies or account data.
    const first = await new Promise<boolean>((resolve, reject) => {
      const request = indexedDB.open('foodguard-push-events', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('seen', { keyPath: 'id' });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('seen', 'readwrite');
        const store = tx.objectStore('seen');
        const prior = store.get(id);
        let fresh = false;
        prior.onsuccess = () => { fresh = !prior.result; if (fresh) store.put({ id, at: Date.now() }); };
        const cursor = store.openCursor();
        cursor.onsuccess = () => { const item = cursor.result; if (item) { if (item.value.at < Date.now() - 7 * 86400000) item.delete(); item.continue(); } };
        tx.oncomplete = () => { db.close(); resolve(fresh); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
    if (first) await worker.registration.showNotification('FoodGuard update', {
      body: 'Open FoodGuard to view your update.', icon: '/icons/icon-192.png?v=foodguard-20261219', badge: '/icons/icon-192.png?v=foodguard-20261219',
      tag: id, data: { path: payload.data?.path },
    });
  });
}
