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
      await expect(page).toHaveURL('/' + role.toLowerCase() + '/dashboard');
      await expect(page.getByRole('button', { name: 'Notifications, 0 unread', exact: true })).toBeVisible();
    }
    expect((await command(volunteer, '/volunteers/me/availability', 'PATCH', { available: true })).status).toBe(200);
    await expect.poll(() => frames.get(org)!.some(f => f.includes('40'))).toBeTruthy();
    const input = { category: 'COOKED', description: 'Synthetic realtime rice', quantity: '4', unit: 'SERVING',
      allergens: ['UNKNOWN'], storageHistory: 'Synthetic storage',
      preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(),
      pickupPoint: { lat: 12.001, lng: 77.001 }, pickupAddress: 'Synthetic pickup' };
    const lot = await command(donor, '/donations', 'POST', input);
    expect(lot.status).toBe(201);
    expect(lot.data.pickupPoint).toEqual(input.pickupPoint);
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
    const key = crypto.randomUUID();
    const reservation = await command(org, `/donations/${lot.data.id}/requests`, 'POST', {}, key);
    expect(reservation.status).toBe(201);
    expect((await command(org, `/donations/${lot.data.id}/requests`, 'POST', {}, key)).data).toEqual(reservation.data);
    expect((await command(org, `/donations/${lot.data.id}/requests`, 'POST', {})).status).toBe(409);
    expect((await command(org, '/donations')).data).toEqual([]);
    await expect.poll(() => received(donor), { timeout: 15000 }).toBe(1);
    await expect.poll(() => received(volunteer), { timeout: 15000 }).toBe(1);
    await expect(volunteer.getByRole('link', { name: 'Review task', exact: true })).toBeVisible();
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
    await expect(volunteer.getByRole('link', { name: 'Review task', exact: true })).toHaveCount(0);
    await expect(donor.getByText(/Assigned.*Use by/)).toBeVisible();
    await expect(org.getByText(/Assigned.*Use by/)).toBeVisible();
    await expect(volunteer.getByText('Assigned', { exact: true })).toBeVisible();
    expect((await command(volunteer, '/deliveries?view=nearby')).data).toEqual([]);
    for (const page of [donor, org, volunteer]) expect((await command(page, job)).data.status).toBe('ASSIGNED');
    const pickup = await command(volunteer, job + '/pickup', 'POST', {
      checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT' });
    expect(pickup.status).toBe(409);
    expect(pickup.message).toBe('An enabled paired device is required.');
    console.log('PASS real sockets, PostgreSQL persistence, nearby dashboard visibility, reservation/claim idempotency; pickup blocked by existing device safety gate.');

    // Keep the mounted dashboard offline while another participant commits an event.
    await expect(org.getByText('New FoodGuard update', { exact: true })).toHaveCount(0, { timeout: 7000 });
    await contexts[1].setOffline(true);
    const before = (await command(donor, '/notifications')).data.items.length;
    expect((await command(volunteer, job + '/release', 'POST', { reason: 'Synthetic reconnect verification' })).status).toBe(200);
    await expect.poll(async () => (await command(donor, '/notifications')).data.items.length).toBe(before + 1);
    await contexts[1].setOffline(false);
    await expect(org.getByRole('button', { name: 'Notifications, 4 unread', exact: true })).toBeVisible({ timeout: 15000 });
    await expect(org.getByText('New FoodGuard update', { exact: true })).toBeVisible();
    const inbox = (await command(org, '/notifications')).data;
    expect(new Set(inbox.items.map((i: { id: string }) => i.id)).size).toBe(inbox.items.length);
    console.log('PASS reconnect inbox, unread count, toast and dashboard recovery.');
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
