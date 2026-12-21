import { test, expect, type Page } from '@playwright/test';

test.skip(process.env.FG_BROWSER_TEST !== 'yes', 'Use the isolated database runner.');
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}');

async function command(page: Page, path: string, method = 'GET', data?: object, key = crypto.randomUUID()) {
  return page.evaluate(async ({ path, method, data, key }) => {
    const modulePath = '/src/auth/api.ts';
    const { accountClient } = await import(modulePath);
    const response = await accountClient.request({ url: path, method, data,
      headers: { 'Idempotency-Key': key }, validateStatus: () => true });
    return { status: response.status, ...response.data };
  }, { path, method, data, key });
}

test('Realtime workflow: three authenticated participants and reconnect recovery', async ({ browser }) => {
  test.setTimeout(180000);
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  const [donor, org, volunteer] = await Promise.all(contexts.map(c => c.newPage()));
  const frames = new Map<Page, string[]>();
  for (const page of [donor, org, volunteer]) {
    frames.set(page, []);
    page.on('websocket', ws => ws.on('framereceived', frame => frames.get(page)!.push(String(frame.payload))));
  }
  const received = (page: Page) => frames.get(page)!.filter(f => f.includes('notification-created')).length;
  try {
    for (const [page, role] of [[donor, 'DONOR'], [org, 'ORPHANAGE'], [volunteer, 'VOLUNTEER']] as const) {
      await page.goto('/login');
      await page.getByLabel('Email address', { exact: true }).fill(accounts[role]);
      await page.getByLabel('Password', { exact: true }).fill(process.env.FG_TEST_PASSWORD!);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL('/' + role.toLowerCase() + '/dashboard', { timeout: 30000 });
      await expect(page.getByRole('button', { name: 'Notifications, 0 unread', exact: true })).toBeVisible();
    }
    expect((await command(volunteer, '/volunteers/me/availability', 'PATCH', { available: true })).status).toBe(200);
    await org.evaluate(async () => {
      const socketModule = '/node_modules/.vite/deps/socket__io-client.js';
      const authModule = '/src/auth/store.ts';
      const apiModule = '/src/auth/api.ts';
      const [{ io }, { useAuth }, { accountClient }] = await Promise.all([import(socketModule), import(authModule), import(apiModule)]);
      const socket = io(new URL(accountClient.defaults.baseURL, location.origin).origin, { path: '/api/socket.io', auth: { accessToken: useAuth.getState().accessToken } });
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Authenticated Socket.IO connection timed out')), 15000);
          socket.once('connect', () => { clearTimeout(timer); resolve(); });
          socket.once('connect_error', (error: Error) => { clearTimeout(timer); reject(error); });
        });
      } finally { socket.disconnect(); }
    });
    const input = { category: 'RICE_BIRYANI', description: 'Synthetic realtime rice', quantity: '4', unit: 'SERVING',
      preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(),
      pickupPoint: { lat: 12.001, lng: 77.001 }, allergens: ['UNKNOWN'], storageHistory: 'Synthetic storage', pickupAddress: 'Synthetic pickup' };
    const lot = await command(donor, '/donations', 'POST', input);
    expect(lot.status).toBe(201);
    expect(lot.data.pickupPoint).toEqual(input.pickupPoint);
    // Fresh signup has no implicit receiving capacity or volunteer availability.
    expect((await command(org, '/donations')).data).toEqual([]);
    expect((await command(org, '/notifications')).data.unread).toBe(0);
    expect((await command(volunteer, '/deliveries?view=nearby')).data).toEqual([]);
    await expect(org.getByRole('link', { name: 'Set receiving capacity', exact: true })).toBeVisible();
    expect((await command(org, '/me/profile', 'PATCH', { capacities: [{ unit: 'SERVING', maximum: '100' }] })).status).toBe(200);
    await expect.poll(() => received(org), { timeout: 15000 }).toBe(1);
    await expect(org.getByRole('button', { name: 'Notifications, 1 unread', exact: true })).toBeVisible();
    await expect(org.getByText('New FoodGuard update', { exact: true })).toBeVisible();
    await expect(org.locator(`a[href="/orphanage/donations/${lot.data.id}"]`)).toBeVisible();
    const nearby = await command(org, '/donations');
    expect(nearby.status).toBe(200);
    const match = nearby.data.find((d: { id: string }) => d.id === lot.data.id);
    expect(match.distanceM).toBeGreaterThan(100);
    expect(match.distanceM).toBeLessThan(300);
    expect((await command(org, '/donations?radiusM=100')).data).toEqual([]);
    expect((await command(donor, '/donations', 'POST', { ...input, useBy: new Date(Date.now() - 1000).toISOString() })).status).toBe(409);
    const far = await command(donor, '/donations', 'POST', { ...input, pickupPoint: { lat: 13, lng: 78 } });
    const oversized = await command(donor, '/donations', 'POST', { ...input, quantity: '101' });
    expect(far.status).toBe(201);
    expect(oversized.status).toBe(201);
    const eligible = (await command(org, '/donations')).data.map((d: { id: string }) => d.id);
    expect(eligible).toEqual([lot.data.id]);
    const persistentInbox = (await command(org, '/notifications')).data;
    await org.reload();
    await expect(org.getByRole('button', { name: 'Notifications, 1 unread', exact: true })).toBeVisible();
    await expect(org.locator(`a[href="/orphanage/donations/${lot.data.id}"]`)).toBeVisible();
    // End the real session, then authenticate again rather than retaining a bearer token.
    await org.goto('/account/profile');
    await org.getByRole('button', { name: 'Sign out', exact: true }).click();
    await org.goto('/login');
    await org.getByLabel('Email address', { exact: true }).fill(accounts.ORPHANAGE);
    await org.getByLabel('Password', { exact: true }).fill(process.env.FG_TEST_PASSWORD!);
    await org.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(org).toHaveURL('/orphanage/dashboard');
    await expect(org.locator(`a[href="/orphanage/donations/${lot.data.id}"]`)).toBeVisible();
    expect((await command(org, '/notifications')).data).toEqual(persistentInbox);
    const key = crypto.randomUUID();
    const reservation = await command(org, `/donations/${lot.data.id}/requests`, 'POST', {}, key);
    expect(reservation.status).toBe(201);
    expect((await command(org, `/donations/${lot.data.id}/requests`, 'POST', {}, key)).data).toEqual(reservation.data);
    expect((await command(org, `/donations/${lot.data.id}/requests`, 'POST', {})).status).toBe(409);
    expect((await command(org, '/donations')).data).toEqual([]);
    await expect.poll(() => received(donor), { timeout: 15000 }).toBe(1);
    await expect.poll(() => received(volunteer), { timeout: 15000 }).toBe(1);
    await expect(volunteer.locator('a[href="/volunteer/tasks?taskId=' + reservation.data.deliveryId + '"]')).toBeVisible();
    expect((await command(volunteer, '/me/profile', 'PATCH', { servicePoint: { lat: 13, lng: 78 } })).status).toBe(200);
    expect((await command(volunteer, '/deliveries?view=nearby')).data).toEqual([]);
    expect((await command(volunteer, '/me/profile', 'PATCH', { servicePoint: { lat: 12, lng: 77 } })).status).toBe(200);
    expect((await command(volunteer, '/deliveries?view=nearby')).data.map((j: { id: string }) => j.id)).toEqual([reservation.data.deliveryId]);
    expect((await command(volunteer, '/volunteers/me/availability', 'PATCH', { available: false })).status).toBe(200);
    expect((await command(volunteer, '/deliveries?view=nearby')).data).toEqual([]);
    expect((await command(volunteer, '/volunteers/me/availability', 'PATCH', { available: true })).status).toBe(200);
    expect((await command(volunteer, '/notifications')).data.unread).toBe(1);
    const job = '/deliveries/' + reservation.data.deliveryId;
    const claimKey = crypto.randomUUID();
    expect((await command(volunteer, job + '/claim', 'POST', {}, claimKey)).status).toBe(200);
    expect((await command(volunteer, job + '/claim', 'POST', {}, claimKey)).status).toBe(200);
    expect((await command(volunteer, job + '/claim', 'POST', {})).status).toBe(409);
    await expect.poll(() => received(donor), { timeout: 15000 }).toBe(2);
    await expect.poll(() => received(org), { timeout: 15000 }).toBe(3);
    await expect(volunteer.locator('a[href="/volunteer/tasks?taskId=' + reservation.data.deliveryId + '"]')).toHaveCount(0);
    await expect(donor.getByText(/Assigned.*Use by/)).toBeVisible();
    await expect(org.getByText(/Assigned.*Use by/)).toBeVisible();
    await expect(volunteer.getByText('Assigned', { exact: true })).toBeVisible();
    expect((await command(volunteer, '/deliveries?view=nearby')).data).toEqual([]);
    for (const page of [donor, org, volunteer]) expect((await command(page, job)).data.status).toBe('ASSIGNED');
    expect((await command(volunteer, job + '/heading', 'POST', {})).status).toBe(200);
    const pickup = await command(volunteer, job + '/pickup', 'POST', {
      checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT' });
    expect(pickup.status).toBe(409);
    expect(pickup.message).toBe('Manual food safety confirmation is required.');
    console.log('PASS real sockets, PostgreSQL persistence, nearby dashboard visibility, reservation/claim idempotency; pickup requires manual food safety confirmation.');

    // Keep the mounted dashboard offline while another participant commits an event.
    await expect(org.getByText('New FoodGuard update', { exact: true })).toHaveCount(0, { timeout: 7000 });
    await contexts[1].setOffline(true);
    const before = (await command(donor, '/notifications')).data.items.length;
    expect((await command(volunteer, job + '/release', 'POST', { reason: 'Synthetic reconnect verification' })).status).toBe(200);
    await expect.poll(async () => (await command(donor, '/notifications')).data.items.length).toBe(before + 1);
    await contexts[1].setOffline(false);
    await expect(org.getByRole('button', { name: 'Notifications, 5 unread', exact: true })).toBeVisible({ timeout: 15000 });
    await expect(org.getByText('New FoodGuard update', { exact: true })).toBeVisible();
    const inbox = (await command(org, '/notifications')).data;
    expect(new Set(inbox.items.map((i: { id: string }) => i.id)).size).toBe(inbox.items.length);
    console.log('PASS reconnect inbox, unread count, toast and dashboard recovery.');
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

test('Realtime workflow: approval backfills eligible persistent notifications', async ({ request }) => {
  test.setTimeout(120000);
  const base = 'http://localhost:5084/api/v1';
  async function login(role: string) {
    const r = await request.post(base + '/auth/login', { headers: { Origin: 'http://localhost:5184' }, data: { email: accounts[role], password: process.env.FG_TEST_PASSWORD! } });
    expect(r.status()).toBe(200);
    return (await r.json()).data as { accessToken: string; user: { id: string } };
  }
  async function api(token: string, path: string, method = 'GET', data?: object) {
    const r = await request.fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': crypto.randomUUID() }, data });
    expect(r.status(), `${method} ${path}`).toBe(method === 'POST' ? 201 : 200);
    return (await r.json()).data;
  }
  const admin = await login('ADMIN'), donor = await login('DONOR');
  let org = await login('ORPHANAGE'), volunteer = await login('VOLUNTEER');
  await api(org.accessToken, '/me/profile', 'PATCH', { capacities: [{ unit: 'SERVING', maximum: '100' }] });
  await api(volunteer.accessToken, '/volunteers/me/availability', 'PATCH', { available: true });
  await api(admin.accessToken, `/admin/users/${org.user.id}`, 'PATCH', { approval: 'SUSPENDED', reason: 'Isolated approval recovery test' });
  const lot = await api(donor.accessToken, '/donations', 'POST', {
    category: 'RICE_BIRYANI', description: 'Isolated approval recovery lot', quantity: '5', unit: 'SERVING', allergens: ['UNKNOWN'], storageHistory: 'Synthetic test fixture', preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(), pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Synthetic test pickup',
  });
  await api(admin.accessToken, `/admin/users/${org.user.id}`, 'PATCH', { approval: 'APPROVED', reason: 'Isolated approval recovery test' });
  org = await login('ORPHANAGE');
  expect((await api(org.accessToken, '/notifications')).items.filter((n: { resourceId: string; kind: string }) => n.resourceId === lot.id && n.kind === 'DONATION_AVAILABLE')).toHaveLength(1);
  expect((await api(org.accessToken, '/donations')).some((d: { id: string }) => d.id === lot.id)).toBe(true);
  await api(admin.accessToken, `/admin/users/${volunteer.user.id}`, 'PATCH', { approval: 'SUSPENDED', reason: 'Isolated approval recovery test' });
  const reservation = await api(org.accessToken, `/donations/${lot.id}/requests`, 'POST', {});
  await api(admin.accessToken, `/admin/users/${volunteer.user.id}`, 'PATCH', { approval: 'APPROVED', reason: 'Isolated approval recovery test' });
  volunteer = await login('VOLUNTEER');
  expect((await api(volunteer.accessToken, '/notifications')).items.filter((n: { resourceId: string; kind: string }) => n.resourceId === reservation.deliveryId && n.kind === 'DELIVERY_AVAILABLE')).toHaveLength(1);
  expect((await api(volunteer.accessToken, '/deliveries?view=nearby')).some((j: { id: string }) => j.id === reservation.deliveryId)).toBe(true);
});


test('Autonomous monitored custody with three participants and no administrator session', async ({ browser }) => {
  test.setTimeout(300000);
  const contexts = await Promise.all([390, 768, 1440].map(width => browser.newContext({ viewport: { width, height: 900 } })));
  const [donor, recipient, volunteer] = await Promise.all(contexts.map(context => context.newPage()));
  try {
    for (const [page, role] of [[donor, 'DONOR'], [recipient, 'ORPHANAGE'], [volunteer, 'VOLUNTEER']] as const) {
      await page.goto('/login');
      await page.getByLabel('Email address', { exact: true }).fill(accounts[role]);
      await page.getByLabel('Password', { exact: true }).fill(process.env.FG_TEST_PASSWORD!);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL('/' + role.toLowerCase() + '/dashboard', { timeout: 30000 });
    }
    const events: Array<{ frame: string; at: number }> = [];
    // The notification inbox and dashboard reconcile from PostgreSQL after reconnect.
    donor.on('websocket', socket => socket.on('framereceived', frame => events.push({ frame: String(frame.payload), at: Date.now() })));
    await donor.reload();
    await expect(donor.getByRole('button', { name: /Notifications/ }).first()).toBeVisible({ timeout: 30000 });
    expect((await command(volunteer, '/volunteers/me/availability', 'PATCH', { available: true })).status).toBe(200);
    const published = await command(donor, '/donations', 'POST', {
      category: 'RICE_BIRYANI', description: 'Isolated monitored browser donation', quantity: '1', unit: 'SERVING',
      allergens: ['UNKNOWN'], storageHistory: 'Isolated fixture', pickupAddress: 'Fixture entrance', pickupPoint: { lat: 12, lng: 77 },
      preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(),
    });
    expect(published.status).toBe(201);
    await expect.poll(async () => (await command(recipient, '/notifications')).data.items.some((item: { resourceId: string }) => item.resourceId === published.data.id), { timeout: 30000 }).toBe(true);
    const reserved = await command(recipient, '/donations/' + published.data.id + '/requests', 'POST', {});
    expect(reserved.status).toBe(201);
    const job = '/deliveries/' + reserved.data.deliveryId;
    expect((await command(volunteer, '/deliveries?view=nearby')).data.some((row: { id: string }) => row.id === reserved.data.deliveryId)).toBe(true);
    for (const action of ['claim', 'heading']) expect((await command(volunteer, job + '/' + action, 'POST', {})).status).toBe(200);
    expect((await command(volunteer, job + '/location', 'POST', {
      lat: 12, lng: 77, accuracyM: 5, consent: true, capturedAt: (await command(volunteer, '/__fixture/time')).capturedAt,
    })).status).toBe(201);
    const pickup = { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true };
    expect((await command(volunteer, job + '/pickup', 'POST', { checklist: pickup.checklist, packagingCondition: pickup.packagingCondition })).status).toBe(409);
    expect((await command(volunteer, job + '/device-assignment', 'POST', { code: 'BROWSER-DEVICE' })).status).toBe(201);
    expect((await command(volunteer, job + '/pickup', 'POST', pickup)).data.status).toBe('PICKED_UP');
    expect((await command(volunteer, '/__fixture/reading', 'POST', {})).count).toBe(1);
    const started = Date.now();
    const transit = await command(volunteer, job + '/transit', 'POST', {});
    const acknowledged = Date.now();
    expect(transit.data.status).toBe('IN_TRANSIT');
    await expect.poll(() => events.some(record => record.frame.includes('IN_TRANSIT') && record.frame.includes(reserved.data.deliveryId)), { timeout: 30000 }).toBe(true);
    const received = events.find(record => record.frame.includes('IN_TRANSIT') && record.frame.includes(reserved.data.deliveryId))!;
    console.log(JSON.stringify({ transitRequestMs: acknowledged - started, transitSocketFromRequestMs: received.at - started, socketMinusHttpAckMs: received.at - acknowledged }));
    expect((await command(volunteer, job + '/location', 'POST', {
      lat: 12, lng: 77, accuracyM: 5, consent: true, capturedAt: (await command(volunteer, '/__fixture/time')).capturedAt,
    })).status).toBe(201);
    expect((await command(volunteer, '/__fixture/reading', 'POST', {})).count).toBe(1);
    const challenge = await command(recipient, job + '/receipt-code', 'POST', { manualSafetyConfirmed: true, inspection: 'Isolated inspection' });
    expect(challenge.status).toBe(202);
    const otp = challenge.data.deliveryCode;
    expect(otp).toMatch(/^\d{6}$/);
    expect((await command(volunteer, '/__fixture/reading', 'POST', {})).count).toBe(1);
    const receipt = await command(volunteer, job + '/volunteer-receipt', 'POST', { otp, inspection: 'Isolated inspection', quantity: '1', unit: 'SERVING', manualSafetyConfirmed: true });
    expect(receipt.data.status).toBe('DELIVERED');
    for (const page of [donor, recipient, volunteer]) expect((await command(page, job)).data.status).toBe('DELIVERED');
    await recipient.reload();
    await expect(recipient.getByRole('button', { name: /Notifications/ }).first()).toBeVisible({ timeout: 30000 });
    expect((await command(recipient, job)).data.status).toBe('DELIVERED');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
