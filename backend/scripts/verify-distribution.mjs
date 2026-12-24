import './isolated-test-preload.mjs';
import { assertIsolatedBrowserServer } from './test-environment.mjs';
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { chromium, expect as assertions } from '../../frontend/node_modules/@playwright/test/index.mjs';

// Explicit opt-in: creates synthetic accounts and retains workflow evidence.
assert.equal(process.env.FG_DISTRIBUTION_TEST, 'yes', 'Authorize synthetic development database testing first.');
await assertIsolatedBrowserServer();
const api = 'http://localhost:5084/api/v1';
const origin = 'http://localhost:5184';
const expect = assertions.configure({ timeout: 25000 });
const suffix = randomBytes(5).toString('hex');
const point = { lat: -40 + Math.random() * 10, lng: 40 + Math.random() * 10 };
const password = randomBytes(16).toString('hex');
const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
const actors = {};
let browser;
let stage = 'launch';
async function call(page, path, method = 'GET', body) {
  return page.evaluate(async ({ path, method, body }) => {
    const { accountClient } = await import('/src/auth/api.ts');
    const r = await accountClient.request({ url: path, method, data: body, headers: { 'Idempotency-Key': globalThis.crypto.randomUUID() } });
    return { status: r.status, body: r.data };
  }, { path, method, body });
}
async function badge(page, n) {
  await expect(page.getByRole('button', { name: `Notifications, ${n} unread`, exact: true })).toBeVisible({ timeout: 20000 });
}
const count = async (owner, resource, kind) => (await db.query(
  'SELECT count(*)::int AS count FROM notifications WHERE owner_id=$1 AND resource_id=$2 AND kind=$3', [owner, resource, kind],
)).rows[0].count;
async function navigate(page, path) {
  await page.evaluate(path => {
    globalThis.history.pushState(null, '', path);
    globalThis.dispatchEvent(new globalThis.PopStateEvent('popstate'));
  }, path);
}
try {
  await db.connect();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER']) {
    stage = 'register/session ' + role;
    const context = await browser.newContext({ baseURL: origin });
    await context.route('**/api/**', route => {
      const url = new URL(route.request().url());
      return ['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '5084' ? route.continue() : route.abort();
    });
    context.setDefaultTimeout(25000);
    const page = await context.newPage();
    const r = await context.request.post(api + '/auth/register', {
      headers: { Origin: origin }, data: {
        email: `distribution-${role.toLowerCase()}-${suffix}@example.invalid`, password, role,
        displayName: 'Synthetic ' + role + ' ' + suffix, adultContact: '9000000000', servicePoint: point,
      },
    });
    assert.equal(r.status(), 201);
    actors[role] = { page, id: (await r.json()).data.user.id, notifications: 0 };
    page.on('websocket', ws => ws.on('framereceived', frame => {
      if (String(frame.payload).includes('notification-created')) actors[role].notifications++;
    }));
    await page.goto('/' + role.toLowerCase() + '/dashboard');
    await expect(page.getByRole('button', { name: /Notifications, \d+ unread/ })).toBeVisible();
  }
  console.log('Three independent browser sessions authenticated using real rotating refresh cookies.');
  const donor = actors.DONOR.page, org = actors.ORPHANAGE.page, vol = actors.VOLUNTEER.page;
  stage = 'initial eligibility';
  await navigate(org, '/orphanage/nearby');
  await expect(org.getByRole('link', { name: 'Set receiving capacity', exact: true })).toBeVisible();
  await navigate(vol, '/volunteer/tasks');
  const availability = vol.waitForResponse(r => r.url() === api + '/volunteers/me/availability' && r.request().method() === 'PATCH');
  await vol.getByRole('switch').click();
  assert.equal((await availability).status(), 200);
  await expect(vol.getByRole('switch')).toBeChecked();
  await badge(org, 0); await badge(vol, 0);
  stage = 'publish UI';
  async function publish(description) {
  await navigate(donor, '/donor/create-donation');
  await donor.getByLabel('Food description', { exact: true }).fill(description);
  await donor.getByLabel('Lot quantity', { exact: true }).fill('12');
  const local = ms => { const d = new Date(ms); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  for (const [label, value] of Object.entries({
    'Preparation time': local(Date.now() - 3600000), 'Declared use-by': local(Date.now() + 86400000),
    Allergens: 'UNKNOWN', 'Storage history': 'Synthetic workflow kept chilled',
    'Pickup address': 'Synthetic authorized development pickup', Latitude: String(point.lat), Longitude: String(point.lng),
  })) await donor.getByLabel(label, { exact: true }).fill(value);
  const published = donor.waitForResponse(r => r.url() === api + '/donations' && r.request().method() === 'POST');
  await donor.getByRole('button', { name: 'Publish donation', exact: true }).click();
  const pr = await published; assert.equal(pr.status(), 201);
  return (await pr.json()).data;
  }
  let description = 'Distribution workflow ' + suffix;
  let lot = await publish(description);
  assert.equal((await db.query('SELECT status FROM donations WHERE id=$1', [lot.id])).rows[0].status, 'AVAILABLE');
  assert.ok(!(await call(org, '/donations')).body.data.some(x => x.id === lot.id));
  console.log('Donation POST 201; PostgreSQL AVAILABLE; missing capacity correctly excludes discovery.');
  stage = 'capacity UI and catch-up notification';
  await org.getByRole('link', { name: 'Set receiving capacity', exact: true }).click();
  await org.getByLabel('Maximum servings', { exact: true }).fill('100');
  await org.getByLabel('Maximum kilograms', { exact: true }).fill('100');
  const saved = org.waitForResponse(r => r.url() === api + '/me/profile' && r.request().method() === 'PATCH');
  await org.getByRole('button', { name: 'Save profile', exact: true }).click();
  assert.equal((await saved).status(), 200);
  await badge(org, 1);
  await navigate(org, '/orphanage/nearby');
  await expect(org.getByRole('link', { name: description, exact: true })).toBeVisible();
  assert.ok((await call(org, '/donations')).body.data.some(x => x.id === lot.id));
  assert.equal(await count(actors.ORPHANAGE.id, lot.id, 'DONATION_AVAILABLE'), 1);
  await call(org, '/me/profile', 'PATCH', { capacities: [{ unit: 'SERVING', maximum: '100' }, { unit: 'KG', maximum: '100' }] });
  assert.equal(await count(actors.ORPHANAGE.id, lot.id, 'DONATION_AVAILABLE'), 1);
  console.log('Capacity PATCH 200; live unread=1; discovery GET includes lot; notification persisted and deduplicated.');
  stage = 'publish to eligible nearby orphanage';
  description = 'Eligible distribution workflow ' + suffix;
  lot = await publish(description);
  await badge(org, 2);
  await expect(org.getByRole('link', { name: description, exact: true })).toBeVisible({ timeout: 20000 });
  assert.equal((await db.query('SELECT status FROM donations WHERE id=$1', [lot.id])).rows[0].status, 'AVAILABLE');
  assert.equal(await count(actors.ORPHANAGE.id, lot.id, 'DONATION_AVAILABLE'), 1);
  console.log('Second donation POST 201; eligible orphanage discovery and notification appeared without navigation or refresh.');
  stage = 'reservation UI';
  await org.getByRole('link', { name: description, exact: true }).click();
  await org.getByRole('button', { name: 'Request full lot', exact: true }).click();
  const reserved = org.waitForResponse(r => r.url() === api + '/donations/' + lot.id + '/requests' && r.request().method() === 'POST');
  await org.getByRole('button', { name: 'Confirm request full lot', exact: true }).click();
  const rr = await reserved; assert.equal(rr.status(), 201);
  const ref = (await rr.json()).data;
  await badge(donor, 1); await badge(vol, 1);
  await expect(vol.getByRole('button', { name: 'Review and claim', exact: true })).toBeVisible({ timeout: 20000 });
  assert.equal((await db.query('SELECT status FROM deliveries WHERE id=$1', [ref.deliveryId])).rows[0].status, 'AWAITING_CLAIM');
  assert.equal(await count(actors.VOLUNTEER.id, ref.deliveryId, 'DELIVERY_AVAILABLE'), 1);
  console.log('Reservation POST 201; persisted delivery AWAITING_CLAIM; donor confirmation and volunteer task/notification appeared without refresh.');
  stage = 'claim UI';
  await navigate(donor, '/donor/deliveries/' + ref.deliveryId);
  await navigate(org, '/orphanage/deliveries/' + ref.deliveryId);
  await expect(donor.getByText('Awaiting claim', { exact: true }).first()).toBeVisible();
  await expect(org.getByText('Awaiting claim', { exact: true }).first()).toBeVisible();
  await vol.getByRole('button', { name: 'Review and claim', exact: true }).click();
  const claimed = vol.waitForResponse(r => r.url() === api + '/deliveries/' + ref.deliveryId + '/claim' && r.request().method() === 'POST');
  await vol.getByRole('button', { name: 'Confirm claim', exact: true }).click();
  assert.equal((await claimed).status(), 200);
  await badge(donor, 2); await badge(org, 4);
  for (const page of [donor, org]) await expect(page.getByText('Synthetic VOLUNTEER ' + suffix, { exact: true })).toBeVisible({ timeout: 20000 });
  const assigned = (await db.query('SELECT status,volunteer_id FROM deliveries WHERE id=$1', [ref.deliveryId])).rows[0];
  assert.equal(assigned.status, 'ASSIGNED'); assert.equal(assigned.volunteer_id, actors.VOLUNTEER.id);
  for (const role of ['DONOR', 'ORPHANAGE']) assert.equal(await count(actors[role].id, ref.deliveryId, 'delivery-updated'), 1);
  for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER']) assert.ok(actors[role].notifications > 0, role + ' received real Socket.IO events');
  console.log('PASS: claim POST 200; PostgreSQL ASSIGNED; donor/orphanage confirmations and volunteer identity synchronized without manual refresh.');
  console.log(JSON.stringify({ donationId: lot.id, deliveryId: ref.deliveryId, socketNotifications: Object.fromEntries(Object.entries(actors).map(([r, a]) => [r, a.notifications])) }));
} catch (error) {
  console.error('FAIL at ' + stage + ': ' + error.message);
  for (const [role, actor] of Object.entries(actors)) console.error(role, actor.page.url(), (await actor.page.locator('body').innerText().catch(() => '')).slice(-1400));
  process.exitCode = 1;
} finally {
  await browser?.close(); await db.end();
}
