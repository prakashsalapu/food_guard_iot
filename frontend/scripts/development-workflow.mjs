/* global console, process, URL, setTimeout, window, document, PopStateEvent, atob, File */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import dotenv from 'dotenv';
import { chromium, expect } from '@playwright/test';

const settings = dotenv.parse(readFileSync('../backend/.env.e2e.local'));
const redact = value => Object.entries(settings).filter(([key]) => /PASSWORD|SECRET|API_KEY|DATABASE_URL|DIRECT_URL/.test(key))
  .reduce((text, [, secret]) => secret ? text.replaceAll(secret, '[redacted]') : text, String(value));
for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
  const url = new URL(settings[key]);
  const ref = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1]
    ?? decodeURIComponent(url.username).split('.').at(-1);
  assert.equal(ref, 'vywwmvcnctkjmctrzdxl', 'Development project required');
}
assert.equal(settings.PORT, '5001');
assert.equal(settings.FRONTEND_ORIGIN, 'http://localhost:5174');
const output = 'test-results/development-e2e';
await mkdir(output, { recursive: true });
const resumed = process.env.E2E_RESUME_REPORT ? JSON.parse(readFileSync(process.env.E2E_RESUME_REPORT)) : null;
const results = resumed?.results.filter(r => r.status === 'PASS' && r.name !== 'Four isolated contexts and normal UI login') ?? [];
const completed = new Map(results.map(r => [r.name, r.evidence]));
const traffic = resumed?.traffic ?? [], pages = {}, contexts = [];
const browser = process.env.E2E_HEADLESS === 'true'
  ? await chromium.launch({ channel: 'msedge', headless: true })
  : await chromium.connectOverCDP('http://127.0.0.1:9222');
const runId = resumed?.runId ?? Date.now().toString(36);
const persist = () => writeFile(`${output}/workflow-${runId}.json`, JSON.stringify({ project: 'vywwmvcnctkjmctrzdxl', runId, results, traffic }, null, 2));
async function check(name, work) {
  if (completed.has(name)) { console.log(`REUSE ${name}`); return completed.get(name); }
  try { const evidence = await work(); results.push({ name, status: 'PASS', evidence }); console.log(`PASS ${name}`); await persist(); return evidence; }
  catch (error) { results.push({ name, status: 'FAIL', error: redact(error.message) }); await persist(); throw error; }
}
async function send(role, path, method = 'GET', data, key) {
  return pages[role].evaluate(async ({ path, method, data, key }) => {
    const { accountClient } = await import('/src/auth/api.ts');
    try { const r = await accountClient.request({ url: path, method, data, headers: key ? { 'Idempotency-Key': key } : {} }); return { status: r.status, ...r.data }; }
    catch (error) { return { status: error.response?.status ?? 0, code: error.response?.data?.code, message: error.response?.data?.message }; }
  }, { path, method, data, key });
}
async function good(role, path, method = 'GET', data, status = 200, key) {
  const r = await send(role, path, method, data, key);
  assert.equal(r.status, status, `${role} ${method} ${path}: ${r.code ?? ''} ${r.message ?? ''}`);
  return r.data;
}
async function navigate(role, path) {
  const p = pages[role];
  await p.evaluate(path => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
  await expect(p).toHaveURL('http://localhost:5174' + path);
  await p.locator('main').waitFor();
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(work, timeout = 18000) {
  const start = Date.now(); let error;
  do { try { return await work(); } catch (e) { error = e; await wait(500); } } while (Date.now() - start < timeout);
  throw error;
}
const food = (quantity = '20', unit = 'SERVING', extra = {}) => ({
  category: 'VEGETABLES', description: `E2E ${runId} ${quantity} ${unit} - do not distribute`, quantity, unit,
  allergens: ['UNKNOWN'], storageHistory: 'UNKNOWN', foodTags: ['Vegetarian', 'Fresh'],
  preparedAt: new Date(Date.now() - 600000).toISOString(), useBy: new Date(Date.now() + 14400000).toISOString(),
  pickupPoint: { lat: 17.783436, lng: 82.780013 }, pickupAddress: 'Development pickup fixture, Ravipalem, India', ...extra,
});

try {
  await check('Four isolated contexts and normal UI login', async () => {
    for (const role of ['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); contexts.push(context);
      const page = await context.newPage(); pages[role] = page;
      page.on('pageerror', error => traffic.push({ role, type: 'pageerror', message: error.message }));
      page.on('response', r => { if (r.url().includes('/api/v1/')) traffic.push({ role, method: r.request().method(), path: new URL(r.url()).pathname, status: r.status() }); });
      await page.goto('http://localhost:5174' + (role === 'ADMIN' ? '/admin/login' : '/login'));
      await page.getByLabel(role === 'ADMIN' ? 'Admin email' : 'Email address', { exact: true }).fill(role === 'ADMIN' ? settings.ADMIN_EMAIL : `${role.toLowerCase()}.e2e@example.invalid`);
      await page.getByLabel('Password', { exact: true }).fill(role === 'ADMIN' ? settings.ADMIN_PASSWORD : settings[`E2E_${role}_PASSWORD`]);
      await page.getByRole('button', { name: role === 'ADMIN' ? 'Sign in to administration' : 'Sign in', exact: true }).click();
      await page.waitForURL(`**/${role.toLowerCase()}/dashboard`, { timeout: 30000 });
      const identity = await page.evaluate(async () => { const { useAuth } = await import('/src/auth/store.ts'); return { role: useAuth.getState().user?.role, api: (await import('/src/auth/api.ts')).accountClient.defaults.baseURL }; });
      assert.equal(identity.role, role); assert.equal(new URL(identity.api).port, '5001');
      await page.evaluate(async () => {
        const { io } = await import('/node_modules/.vite/deps/socket__io-client.js');
        const { useAuth } = await import('/src/auth/store.ts');
        window.e2eSocketEvents = [];
        window.e2eSocket = io('http://localhost:5001', { path: '/api/socket.io', auth: { accessToken: useAuth.getState().accessToken } });
        for (const event of ['notification-created', 'delivery-updated', 'location-updated'])
          window.e2eSocket.on(event, payload => window.e2eSocketEvents.push({ event, eventId: payload.eventId, id: payload.id, deliveryId: payload.deliveryId }));
        await new Promise((resolve, reject) => { if (window.e2eSocket.connected) resolve(); else { window.e2eSocket.once('connect', resolve); window.e2eSocket.once('connect_error', reject); } });
      });
    }
    return { roles: Object.keys(pages), backendPort: 5001 };
  });

  await check('Capacity configured and role authorization enforced', async () => {
    const profile = await good('ORPHANAGE', '/me/profile');
    assert.equal(profile.capacities.find(c => c.unit === 'SERVING').maximum, '100');
    assert.equal(profile.capacities.find(c => c.unit === 'KG').maximum, '50');
    for (const [role, path] of [['DONOR', '/admin/overview'], ['ORPHANAGE', '/admin/users'], ['VOLUNTEER', '/donations'], ['ADMIN', '/donations']]) assert.equal((await send(role, path)).status, 403);
    return { capacities: profile.capacities };
  });

  await check('Scoped Cloudinary upload and unclaimed asset cleanup', async () => {
    const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp');
    const png = await sharp('src/dashboard/assets/cat-produce.webp').png().toBuffer();
    const photoId = await pages.DONOR.evaluate(async encoded => {
      const { foodApi } = await import('/src/food/api.ts');
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      return foodApi.upload(new File([bytes], 'scoped-e2e-produce.png', { type: 'image/png' }), () => {});
    }, png.toString('base64'));
    const { Client } = createRequire(new URL('../../backend/package.json', import.meta.url))('pg');
    const db = new Client({ connectionString: settings.DIRECT_URL, connectionTimeoutMillis: 10000 });
    let asset;
    try { await db.connect(); asset = (await db.query('SELECT private_asset_key FROM photos WHERE id=$1', [photoId])).rows[0]?.private_asset_key; }
    finally { await db.end(); }
    assert.equal(asset, 'foodguard/development/e2e/' + photoId);
    await good('DONOR', '/photos/' + photoId, 'DELETE', undefined, 204);
    assert.equal((await send('DONOR', '/photos/' + photoId)).status, 404);
    return { photoId, asset, deleted: true };
  });

  const lot = await check('Publish donation through UI with real photo and Geoapify address', async () => {
    const page = pages.DONOR; await navigate('DONOR', '/donor/create-donation');
    await page.getByLabel('Food description', { exact: true }).fill(food().description);
    await page.getByLabel('Quantity (servings)', { exact: true }).fill('20');
    const times = await page.evaluate(() => { const local = t => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }; return { prepared: local(Date.now() - 600000), expiry: local(Date.now() + 14400000) }; });
    await page.locator('[name="preparedAt"]').fill(times.prepared); await page.locator('[name="useBy"]').fill(times.expiry);
    for (const name of ['Vegetarian', 'Fresh']) await page.getByRole('button', { name, exact: true }).click();
    await page.getByLabel('Pickup address', { exact: true }).fill('Ravipalem');
    await page.locator('.food-address-results button').first().waitFor({ timeout: 15000 });
    await page.locator('.food-address-results button').first().click();
    const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp');
    const image = await sharp('src/dashboard/assets/cat-produce.webp').png().toBuffer();
    await page.locator('input[type=file]').setInputFiles({ name: 'development-produce-test.png', mimeType: 'image/png', buffer: image });
    await page.getByRole('button', { name: 'Publish donation', exact: true }).click();
    await page.waitForURL(/\/donor\/donations\/[a-f0-9-]+$/, { timeout: 60000 });
    const id = new URL(page.url()).pathname.split('/').at(-1); const data = await good('DONOR', '/donations/' + id);
    assert.equal(data.quantity, '20'); assert.ok(data.photoId); assert.deepEqual(data.foodTags, ['Vegetarian', 'Fresh']); assert.deepEqual(data.allergens, ['UNKNOWN']);
    await page.screenshot({ path: `${output}/donation-created-${runId}.png`, fullPage: true });
    return data;
  });

  await check('Persistence, editing, search, filters and invalid food rejection', async () => {
    const current = await good('DONOR', '/donations/' + lot.id);
    const edited = current.description === lot.description + ' edited' ? current : await good('DONOR', '/donations/' + lot.id, 'PATCH', { description: lot.description + ' edited', expectedVersion: lot.version });
    assert.equal(edited.version, lot.version + 1);
    assert.equal((await send('DONOR', '/donations/' + lot.id, 'PATCH', { description: 'Stale edit', expectedVersion: lot.version })).status, 409);
    const list = await send('DONOR', '/donations?search=' + runId + '&category=VEGETABLES&status=AVAILABLE');
    assert.equal(list.status, 200); assert.ok(list.data.some(d => d.id === lot.id));
    assert.equal((await send('DONOR', '/donations', 'POST', food('1.5'))).status, 400);
    assert.equal((await send('DONOR', '/donations', 'POST', food('1', 'SERVING', { useBy: new Date(Date.now() - 1000).toISOString() }))).status, 409);
    return { donationId: lot.id, editedVersion: edited.version };
  });

  await check('5000m matching, capacity restrictions and persistent real-time notification', async () => {
    const witness = await good('DONOR', '/donations', 'POST', food('1', 'SERVING', { description: `E2E ${runId} live notification witness` }), 201);
    await eventually(async () => { const inbox = await good('ORPHANAGE', '/notifications'); assert.ok(inbox.items.some(n => n.resourceId === witness.id)); });
    await eventually(async () => { const inbox = await good('ORPHANAGE', '/notifications'); assert.ok(inbox.items.some(n => n.resourceId === lot.id && n.kind === 'DONATION_AVAILABLE')); assert.equal(new Set(inbox.items.map(n => n.id)).size, inbox.items.length); return inbox.unread; });
    await expect(pages.ORPHANAGE.getByRole('button', { name: /Notifications, [1-9]\d* unread/ })).toBeVisible({ timeout: 20000 });
    await eventually(async () => { assert.ok(await pages.ORPHANAGE.evaluate(() => window.e2eSocketEvents.some(e => e.event === 'notification-created'))); });
    await good('DONOR', `/donations/${witness.id}/cancel`, 'POST', { reason: 'E2E live notification fixture complete' });
    const near = await good('ORPHANAGE', '/donations?radiusM=5000'); assert.ok(near.some(d => d.id === lot.id));
    const far = await good('DONOR', '/donations', 'POST', food('1', 'SERVING', { pickupPoint: { lat: 18, lng: 84 } }), 201);
    const huge = await good('DONOR', '/donations', 'POST', food('101'), 201);
    const eligible = await good('ORPHANAGE', '/donations?radiusM=5000'); assert.ok(!eligible.some(d => [far.id, huge.id].includes(d.id)));
    assert.equal((await send('ORPHANAGE', `/donations/${huge.id}/requests`, 'POST', {}, randomUUID())).status, 409);
    assert.equal((await send('ORPHANAGE', `/donations/${far.id}/requests`, 'POST', {}, randomUUID())).status, 403);
    await good('DONOR', `/donations/${far.id}/cancel`, 'POST', { reason: 'E2E distance fixture complete' });
    await good('DONOR', `/donations/${huge.id}/cancel`, 'POST', { reason: 'E2E capacity fixture complete' });
    return { distanceM: near.find(d => d.id === lot.id).distanceM };
  });

  const reservation = await check('Reservation, idempotency and capacity deduction', async () => {
    const key = randomUUID(); const r = await good('ORPHANAGE', `/donations/${lot.id}/requests`, 'POST', {}, 201, key);
    assert.deepEqual(await good('ORPHANAGE', `/donations/${lot.id}/requests`, 'POST', {}, 201, key), r);
    assert.equal((await send('ORPHANAGE', `/donations/${lot.id}/requests`, 'POST', {}, randomUUID())).status, 409);
    const p = await good('ORPHANAGE', '/me/profile'); assert.equal(p.capacities.find(c => c.unit === 'SERVING').reserved, '20'); assert.equal(p.capacities.find(c => c.unit === 'KG').reserved, '0');
    assert.equal((await send('ORPHANAGE', '/me/profile', 'PATCH', { capacities: [{ unit: 'SERVING', maximum: '19' }] })).status, 409);
    return r;
  });

  await check('Volunteer notification, claim and participant synchronization', async () => {
    const id = reservation.deliveryId;
    await eventually(async () => { const inbox = await good('VOLUNTEER', '/notifications'); assert.ok(inbox.items.some(n => n.resourceId === id && n.kind === 'DELIVERY_AVAILABLE')); });
    await expect(pages.VOLUNTEER.getByRole('button', { name: /Notifications, [1-9]\d* unread/ })).toBeVisible({ timeout: 20000 });
    const tasks = await good('VOLUNTEER', '/deliveries?view=nearby'); assert.ok(tasks.some(t => t.id === id));
    const key = randomUUID(); await good('VOLUNTEER', `/deliveries/${id}/claim`, 'POST', {}, 200, key); await good('VOLUNTEER', `/deliveries/${id}/claim`, 'POST', {}, 200, key);
    for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) { const detail = await good(role, '/deliveries/' + id); assert.equal(detail.status, 'ASSIGNED'); }
    for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'])
      await eventually(async () => { assert.ok(await pages[role].evaluate(id => window.e2eSocketEvents.some(e => e.event === 'delivery-updated' && e.deliveryId === id), id)); });
    await navigate('VOLUNTEER', '/volunteer/delivery'); await expect(pages.VOLUNTEER.getByText('Assigned', { exact: true }).first()).toBeVisible();
    return { deliveryId: id };
  });

  await check('Real road route, map and navigation endpoints', async () => {
    const id = reservation.deliveryId; const detail = await good('VOLUNTEER', '/deliveries/' + id); assert.ok(detail.pickupAddress); assert.ok(detail.dropoffAddress);
    const route = await good('VOLUNTEER', `/deliveries/${id}/route`); assert.ok(route.distanceM > 0); assert.ok(route.durationSeconds > 0); assert.ok(route.lines[0].length > 1);
    await expect(pages.VOLUNTEER.locator('.leaflet-container').first()).toBeVisible({ timeout: 20000 });
    assert.ok((await pages.VOLUNTEER.getByRole('link', { name: 'Navigate to pickup' }).getAttribute('href')).includes('api=1'));
    return { distanceM: route.distanceM, durationSeconds: route.durationSeconds };
  });

  await check('Disconnected-device safety and pre-pickup GPS restrictions', async () => {
    const id = reservation.deliveryId;
    const pickup = await send('VOLUNTEER', `/deliveries/${id}/pickup`, 'POST', { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT' }, randomUUID());
    assert.equal(pickup.status, 409); assert.equal(pickup.message, 'An enabled paired device is required.');
    assert.equal((await good('VOLUNTEER', '/deliveries/' + id)).status, 'ASSIGNED');
    const r = await send('VOLUNTEER', `/deliveries/${id}/location`, 'POST', { lat: 17.79, lng: 82.79, accuracyM: 10, capturedAt: new Date().toISOString(), consent: true });
    assert.equal(r.status, 409);
    return { pickupBlocked: true, gpsWriteBlockedBeforePickup: true, sensorReadingsFabricated: false };
  });

  await check('Release, reclaim, cancellation and full capacity restoration', async () => {
    const id = reservation.deliveryId;
    await good('VOLUNTEER', `/deliveries/${id}/release`, 'POST', { reason: 'E2E voluntary release' });
    assert.equal((await good('ORPHANAGE', '/deliveries/' + id)).status, 'AWAITING_CLAIM');
    await good('VOLUNTEER', `/deliveries/${id}/claim`, 'POST', {}, 200, randomUUID());
    await good('ORPHANAGE', `/deliveries/${id}/cancel`, 'POST', { reason: 'E2E hardware-independent workflow complete' });
    assert.equal((await good('DONOR', '/donations/' + lot.id)).status, 'AVAILABLE');
    const p = await good('ORPHANAGE', '/me/profile'); assert.equal(p.capacities.find(c => c.unit === 'SERVING').reserved, '0');
    assert.equal((await good('VOLUNTEER', '/deliveries/' + id)).status, 'CANCELLED');
    await good('DONOR', `/donations/${lot.id}/cancel`, 'POST', { reason: 'E2E fixture complete; do not distribute' });
    return { reservedServings: '0', deliveryStatus: 'CANCELLED' };
  });

  await check('Notification persistence, mark read, mark all and duplicate prevention', async () => {
    const before = await good('ORPHANAGE', '/notifications'); assert.ok(before.items.length); assert.equal(new Set(before.items.map(n => n.id)).size, before.items.length);
    const id = before.items.find(n => !n.readAt).id;
    await good('ORPHANAGE', '/notifications/' + id, 'PATCH', { read: true });
    const after = await good('ORPHANAGE', '/notifications'); assert.equal(after.unread, before.unread - 1);
    await good('ORPHANAGE', '/notifications/' + id, 'PATCH', { read: true }); assert.equal((await good('ORPHANAGE', '/notifications')).unread, after.unread);
    await good('ORPHANAGE', '/notifications/read-all', 'POST', {}); assert.equal((await good('ORPHANAGE', '/notifications')).unread, 0);
    await pages.ORPHANAGE.reload(); await pages.ORPHANAGE.waitForURL('**/orphanage/**');
    await expect(pages.ORPHANAGE.getByRole('button', { name: 'Notifications, 0 unread' })).toBeVisible();
    assert.equal((await good('ORPHANAGE', '/notifications')).unread, 0);
    return { notifications: before.items.length };
  });

  await check('Kilogram reservations remain independent and restore capacity', async () => {
    const kg = await good('DONOR', '/donations', 'POST', food('12.5', 'KG'), 201);
    const r = await good('ORPHANAGE', `/donations/${kg.id}/requests`, 'POST', {}, 201, randomUUID());
    const p = await good('ORPHANAGE', '/me/profile');
    assert.equal(p.capacities.find(c => c.unit === 'KG').reserved, '12.5');
    assert.equal(p.capacities.find(c => c.unit === 'SERVING').reserved, '0');
    await good('ORPHANAGE', `/deliveries/${r.deliveryId}/cancel`, 'POST', { reason: 'E2E kilogram fixture complete' });
    assert.equal((await good('ORPHANAGE', '/me/profile')).capacities.find(c => c.unit === 'KG').reserved, '0');
    await good('DONOR', `/donations/${kg.id}/cancel`, 'POST', { reason: 'E2E kilogram fixture complete' });
    return { kilogramReservation: '12.5', reservedAfterCancellation: '0' };
  });

  await check('Admin statistics, records, search, pagination and empty device states', async () => {
    const overview = await good('ADMIN', '/admin/overview'); assert.equal(overview.totals.users, 4); assert.ok(overview.totals.donations >= 4);
    const users = await send('ADMIN', '/admin/users?limit=2'); assert.equal(users.data.length, 2); assert.ok(users.nextCursor);
    const next = await send('ADMIN', '/admin/users?limit=2&cursor=' + encodeURIComponent(users.nextCursor)); assert.equal(next.data.length, 2); assert.ok(users.data.every(u => !next.data.some(n => n.id === u.id)));
    const search = await good('ADMIN', '/admin/users?search=Orphan%20Dune&role=ORPHANAGE'); assert.equal(search.length, 1);
    const devices = await good('ADMIN', '/admin/devices'); assert.deepEqual(devices, []);
    return { totalUsers: overview.totals.users, donations: overview.totals.donations, paginationDistinct: true, devices: 0 };
  });

  await check('Participant route polylines and responsive active maps', async () => {
    const fixture = await good('DONOR', '/donations', 'POST', food('1', 'SERVING', { description: `E2E ${runId} participant map fixture` }), 201);
    const allocation = await good('ORPHANAGE', `/donations/${fixture.id}/requests`, 'POST', {}, 201, randomUUID());
    await good('VOLUNTEER', `/deliveries/${allocation.deliveryId}/claim`, 'POST', {}, 200, randomUUID());
    const checks = [];
    try {
      for (const role of ['VOLUNTEER', 'DONOR', 'ORPHANAGE']) {
        await navigate(role, role === 'VOLUNTEER' ? '/volunteer/delivery' : `/${role.toLowerCase()}/deliveries/${allocation.deliveryId}`);
        if (role !== 'VOLUNTEER') await pages[role].getByRole('button', { name: 'Show map', exact: true }).click({ timeout: 30000 });
        await expect(pages[role].locator('.leaflet-container').first()).toBeVisible({ timeout: 30000 });
        await expect.poll(() => pages[role].locator('.leaflet-overlay-pane path').count(), { timeout: 30000 }).toBeGreaterThan(0);
        await expect(pages[role].getByText(/km by road/)).toBeVisible();
        for (const width of [360, 390, 768, 1024, 1280, 1440]) {
          await pages[role].setViewportSize({ width, height: 900 }); await wait(250);
          const dimensions = await pages[role].evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
          assert.equal(dimensions.client, dimensions.scroll, `${role} active map overflow at ${width}`);
          await pages[role].locator('.leaflet-container').first().screenshot({ path: `${output}/${role.toLowerCase()}-route-${width}-${runId}.png` });
          checks.push({ role, width, ...dimensions });
        }
      }
    } finally {
      await good('ORPHANAGE', `/deliveries/${allocation.deliveryId}/cancel`, 'POST', { reason: 'E2E responsive map verification complete' });
      await good('DONOR', `/donations/${fixture.id}/cancel`, 'POST', { reason: 'E2E responsive map fixture complete' });
    }
    return { deliveryId: allocation.deliveryId, maps: 3, measurements: checks };
  });

  await check('All role pages and settings render at six viewport widths', async () => {
    const routes = {
      DONOR: ['dashboard', 'create-donation', 'donations', 'requests', 'deliveries', 'history'],
      ORPHANAGE: ['dashboard', 'nearby', 'allocated', 'requests', 'deliveries', 'received', 'history'],
      VOLUNTEER: ['dashboard', 'tasks', 'delivery', 'monitoring', 'history'],
      ADMIN: ['dashboard', 'users', 'donations', 'requests', 'deliveries', 'volunteers', 'notifications', 'monitoring', 'devices', 'settings'],
    };
    const measurements = [];
    for (const [role, paths] of Object.entries(routes)) {
      for (const path of [...paths.map(p => `/${role.toLowerCase()}/${p}`), '/account/profile']) {
        await navigate(role, path);
        await pages[role].evaluate(async () => { const { queryClient } = await import('/src/lib/query-client.ts'); const start = Date.now(); while (queryClient.isFetching() && Date.now() - start < 20000) await new Promise(r => setTimeout(r, 100)); });
        for (const width of [360, 390, 768, 1024, 1280, 1440]) {
          await pages[role].setViewportSize({ width, height: 900 }); await wait(200);
          const m = await pages[role].evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
          measurements.push({ role, path, width, ...m }); assert.equal(m.scroll, m.client, `${role} ${path} overflow at ${width}`);
          if (path.endsWith('/dashboard')) await pages[role].screenshot({ path: `${output}/${role.toLowerCase()}-dashboard-${width}-${runId}.png`, fullPage: true });
        }
      }
    }
    await writeFile(`${output}/layout-${runId}.json`, JSON.stringify(measurements, null, 2));
    return { pages: measurements.length / 6, widths: 6, measurements: measurements.length };
  });

  await check('Profile editing, image upload/removal and settings sections', async () => {
    const page = pages.DONOR; await navigate('DONOR', '/account/profile/edit');
    await page.getByLabel('Address (optional)', { exact: true }).fill(`E2E ${runId} updated donor pickup address`);
    await page.getByRole('button', { name: 'Save profile', exact: true }).click();
    await page.waitForURL('**/account/profile');
    assert.equal((await good('DONOR', '/me/profile')).address, `E2E ${runId} updated donor pickup address`);
    await navigate('DONOR', '/account/profile/edit');
    const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp');
    const png = await sharp('src/dashboard/assets/cat-produce.webp').png().toBuffer();
    await page.locator('.fg-picture-file input[type=file]').setInputFiles({ name: 'e2e-avatar.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Upload picture', exact: true }).click();
    await expect(page.getByText('Profile picture updated.', { exact: true })).toBeVisible({ timeout: 45000 });
    assert.ok((await good('DONOR', '/me/profile')).imageUrl);
    await page.getByRole('button', { name: 'Remove picture', exact: true }).click();
    await eventually(async () => assert.equal((await good('DONOR', '/me/profile')).imageUrl, null));
    for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
      await navigate(role, '/account/profile');
      for (const [tab, heading] of [['Notifications', 'Notification preferences'], ['Privacy', 'Privacy settings'], ['Security', 'Active sessions']]) {
        await pages[role].getByRole('button', { name: tab, exact: true }).click();
        await expect(pages[role].getByRole('heading', { name: heading, exact: true })).toBeVisible();
      }
    }
    return { addressPersisted: true, scopedProfileUploadRemoved: true, settingsSections: 12 };
  });

  await check('Refresh, sign-out and re-login retain role isolation', async () => {
    for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
      const page = pages[role]; await navigate(role, '/account/profile'); await page.reload();
      await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible({ timeout: 30000 });
      assert.equal((await good(role, '/me')).role, role);
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.waitForURL('**/login');
      await page.goto('http://localhost:5174' + (role === 'ADMIN' ? '/admin/login' : '/login'));
      await page.getByLabel(role === 'ADMIN' ? 'Admin email' : 'Email address', { exact: true }).fill(role === 'ADMIN' ? settings.ADMIN_EMAIL : `${role.toLowerCase()}.e2e@example.invalid`);
      await page.getByLabel('Password', { exact: true }).fill(role === 'ADMIN' ? settings.ADMIN_PASSWORD : settings[`E2E_${role}_PASSWORD`]);
      await page.getByRole('button', { name: role === 'ADMIN' ? 'Sign in to administration' : 'Sign in', exact: true }).click();
      await page.waitForURL(`**/${role.toLowerCase()}/dashboard`, { timeout: 30000 });
      for (const other of Object.keys(pages).filter(other => other !== role)) assert.equal((await good(other, '/me')).role, other);
    }
    return { roles: 4, refresh: true, logoutLogin: true, otherContextsUnaffected: true };
  });

  await check('Admin user actions enforce suspension and protect self approval', async () => {
    const volunteer = await good('VOLUNTEER', '/me'); const admin = await good('ADMIN', '/me');
    assert.equal((await send('ADMIN', '/admin/users/' + admin.id, 'PATCH', { approval: 'SUSPENDED', reason: 'E2E self-protection check' })).status, 403);
    await good('ADMIN', '/admin/users/' + volunteer.id, 'PATCH', { approval: 'SUSPENDED', reason: 'E2E suspended participant authorization' });
    const blocked = await send('VOLUNTEER', '/deliveries?view=nearby'); assert.ok([401, 403].includes(blocked.status));
    await good('ADMIN', '/admin/users/' + volunteer.id, 'PATCH', { approval: 'APPROVED', reason: 'E2E participant restored after authorization test' });
    await pages.VOLUNTEER.goto('http://localhost:5174/login');
    await pages.VOLUNTEER.getByLabel('Email address', { exact: true }).fill('volunteer.e2e@example.invalid');
    await pages.VOLUNTEER.getByLabel('Password', { exact: true }).fill(settings.E2E_VOLUNTEER_PASSWORD);
    await pages.VOLUNTEER.getByRole('button', { name: 'Sign in', exact: true }).click();
    await pages.VOLUNTEER.waitForURL('**/volunteer/dashboard', { timeout: 30000 });
    assert.equal((await good('VOLUNTEER', '/me')).approval, 'APPROVED');
    await navigate('ADMIN', '/admin/users');
    await pages.ADMIN.getByPlaceholder('Email or name', { exact: true }).fill('Orphan Dune');
    await pages.ADMIN.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(pages.ADMIN.getByRole('link', { name: 'Orphan Dune E2E', exact: true })).toBeVisible();
    return { selfProtected: true, suspendedAccessDenied: true, volunteerRestored: true, userSearchUi: true };
  });
  await persist();
  console.log(JSON.stringify({ runId, checks: results.length, passed: results.every(r => r.status === 'PASS'), report: `${output}/workflow-${runId}.json` }));
} catch (error) {
  console.error(redact(error.stack ?? error.message));
  process.exitCode = 1;
} finally {
  await persist();
  if (process.env.E2E_KEEP_OPEN === 'true' && results.every(r => r.status === 'PASS')) {
    console.log('Development role contexts are open for review. Ctrl+C closes these test contexts.');
    await new Promise(resolve => process.once('SIGINT', resolve));
  }
  for (const context of contexts) await context.close();
  await browser.close();
}
