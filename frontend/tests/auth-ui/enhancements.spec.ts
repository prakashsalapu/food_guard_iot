import { test, expect, chromium } from '@playwright/test';

test('PWA manifest, branded icons, active worker and browser installability', async () => {
  const context = await chromium.launchPersistentContext('', { channel: 'msedge', headless: true, baseURL: 'http://localhost:5187' });
  const page = await context.newPage();
  try {
  await page.route('**/api/**', route => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Sign in required.' } }));
  await page.goto('/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.name).toBe('FoodGuard'); expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(['192x192', '512x512']);
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).headers()['content-type']).toContain('image/png');
  const cdp = await context.newCDPSession(page);
  const result = await cdp.send('Page.getAppManifest');
  expect(result.errors).toEqual([]);
  const installability = await cdp.send('Page.getInstallabilityErrors');
  expect(installability.installabilityErrors).toEqual([]);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  const manifestId = 'http://localhost:5187/';
  await cdp.send('PWA.install', { manifestId });
  try { expect(await cdp.send('PWA.getOsAppState', { manifestId })).toHaveProperty('badgeCount'); }
  finally { await cdp.send('PWA.uninstall', { manifestId }); }
  } finally { await context.close(); }
});

test('offline navigation displays generic recovery and keeps API/auth data out of caches', async ({ page, context }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Sign in required.' } }));
  await page.goto('/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto('/donor/donations/private-resource');
  await expect(page.getByText('You are offline. Reconnect to view your account and make changes.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  await context.setOffline(false);
});

test('authorized volunteer sees recorded timeline, contact links and saved navigation coordinates', async ({ page }) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const user = { id, role: 'VOLUNTEER', approval: 'APPROVED', verified: true };
  const now = new Date().toISOString();
  const delivery = { id, status: 'ASSIGNED', version: 1, quantity: '2', unit: 'KG', category: 'COOKED',
    useBy: new Date(Date.now() + 1800000).toISOString(), permittedActions: [], pickupLat: 17.6, pickupLng: 83.2, dropoffLat: 17.7, dropoffLng: 83.3,
    donorContact: '+919000000001', recipientContact: '+919000000002', pickupAddress: 'Saved pickup', dropoffAddress: 'Saved destination',
    progress: { current: 'ASSIGNED', phase: 'ASSIGNED', label: 'Accepted', timestamp: now, events: [], steps: [
      { id: 'ASSIGNED', label: 'Accepted', state: 'active', timestamp: now },
      { id: 'HEADING_TO_PICKUP', label: 'Heading to Pickup', state: 'pending', timestamp: null },
      { id: 'PICKED_UP', label: 'Picked Up', state: 'pending', timestamp: null },
      { id: 'IN_TRANSIT', label: 'In Transit', state: 'pending', timestamp: null },
      { id: 'DELIVERED', label: 'Delivered', state: 'pending', timestamp: null },
    ] },
    timeline: [{ id: 'published', to_state: 'AVAILABLE', timestamp: now }, { id: 'reserved', to_state: 'RESERVED', timestamp: now }, { id: 'assigned', to_state: 'ASSIGNED', timestamp: now }] };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
    if (path.endsWith('/auth/refresh')) return route.fulfill({ json: { data: { accessToken: 'test-access', csrfToken: 'test-csrf', user } } });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
    if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Test volunteer', adultContact: '+919000000003', address: null, servicePoint: { lat: 17.6, lng: 83.2 }, capacities: [], available: true } } });
    if (path.endsWith('/notifications')) return route.fulfill({ json: { data: { items: [], unread: 0 } } });
    if (path.endsWith('/deliveries/' + id)) return route.fulfill({ json: { data: delivery } });
    if (path.endsWith('/deliveries')) return route.fulfill({ json: { data: [{ id, status: 'ASSIGNED', version: 1, quantity: '2', unit: 'KG', category: 'COOKED', distanceM: null, createdAt: now, useBy: delivery.useBy }], nextCursor: null } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/volunteer/delivery');
  await expect(page.getByRole('heading', { name: 'Delivery progress', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Delivery progress' }).getByText('Accepted', { exact: true })).toBeVisible();
  await expect(page.locator('.rider-activity time').first()).toHaveAttribute('datetime', now);
  await expect(page.getByText('Arrived', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Receipt confirmed', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Navigate to pickup' })).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=17.6%2C83.2&travelmode=driving');
  await expect(page.getByRole('link', { name: 'Navigate to destination' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'WhatsApp', exact: true }).first()).toHaveAttribute('href', 'https://wa.me/919000000001');
  await expect(page.getByRole('link', { name: 'Call', exact: true }).first()).toHaveAttribute('href', 'tel:+919000000001');
  await expect(page.getByRole('link', { name: 'Navigate to pickup' })).toBeVisible();
});
