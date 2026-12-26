/// <reference lib="webworker" />
import { initializeApp } from 'firebase/app';
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw';
import { claimNotification, isFreshNotification, isLiveNotification, readSoundPreference } from './notification-state';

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
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#15552f"><title>FoodGuard offline</title><script>try{const p=localStorage.getItem('foodguard-theme');if(p==='dark'||(p!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.dataset.theme='dark';document.querySelector('meta[name="theme-color"]').content='#20231f'}}catch{if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.dataset.theme='dark'}</script><style>html{color-scheme:light}body{background:#faf8ef;color:#15552f;font:18px system-ui;padding:24px}html[data-theme=dark]{color-scheme:dark}html[data-theme=dark] body{background:#20231f;color:#f0f4f1}html[data-theme=dark] button{background:#252a25;color:#f0f4f1;border:1px solid #a6b2aa;padding:8px 12px}</style><body><h1>FoodGuard</h1><p>You are offline. Reconnect to view your account and make changes.</p><button onclick="location.reload()">Try again</button></body></html>`,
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
    if (existing) { if (existing.url !== target.href) await existing.navigate(target.href); await existing.focus(); }
    else await worker.clients.openWindow(target.href);
  })());
});
if (Object.values(__FIREBASE_CONFIG__).every(Boolean)) {
  onBackgroundMessage(getMessaging(initializeApp(__FIREBASE_CONFIG__)), async payload => {
    const id = payload.data?.eventId;
    if (!id) return;
    // Legacy payloads remain visible, but cannot make a sound without freshness metadata.
    const event = isLiveNotification(payload.data) ? payload.data : { eventId: id, ownerId: 'legacy', createdAt: new Date(0).toISOString() };
    let first = true;
    let sound = false;
    try {
      const claim = await claimNotification(event, true);
      first = claim.display;
      sound = claim.sound && isFreshNotification(event) && await readSoundPreference() === true;
    } catch { /* Preserve visible notifications but fail quiet if storage is blocked. */ }
    if (first) await worker.registration.showNotification(event.severity === 'CRITICAL' ? 'FoodGuard food safety alert' : payload.data?.title || 'FoodGuard update', {
      body: event.severity === 'CRITICAL' ? 'Open FoodGuard to view your update.' : payload.data?.body || 'Open FoodGuard to view your update.', icon: '/icons/icon-192.png?v=foodguard-20261219', badge: '/icons/icon-192.png?v=foodguard-20261219',
      // null permits the platform's default sound and respects its silent/DND settings.
      silent: sound ? null : true,
      tag: `${event.ownerId}:${id}`, data: { path: payload.data?.path },
    });
  });
}
