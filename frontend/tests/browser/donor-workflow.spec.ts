import { test, expect, type Page } from '@playwright/test';
test.skip(process.env.FG_BROWSER_TEST !== 'yes', 'Use the isolated development database runner.');
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}');
const ready = { timeout: 35000 };
async function command(page: Page, path: string, method = 'GET', data?: object, key = crypto.randomUUID()) {
  return page.evaluate(async ({ path, method, data, key }) => {
    const modulePath = '/src/auth/api.ts';
    const { accountClient } = await import(modulePath);
    const response = await accountClient.request({ url: path, method, data, headers: { 'Idempotency-Key': key }, validateStatus: () => true });
    return { status: response.status, ...response.data };
  }, { path, method, data, key });
}
async function login(page: Page, role: string) {
  await page.goto(role === 'ADMIN' ? '/admin/login' : '/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel(role === 'ADMIN' ? 'Admin email' : 'Email address', { exact: true }).fill(accounts[role]);
  await page.getByLabel('Password', { exact: true }).fill(process.env.FG_TEST_PASSWORD!);
  await page.getByRole('button', { name: role === 'ADMIN' ? 'Sign in to administration' : 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`, ready);
}
function localInput(date: Date) { return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }

test('Donor overhaul workflow: publish, reserve, GPS, hold, resume, verified handover and sessions', async ({ browser }, info) => {
  test.setTimeout(600000);
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext({ viewport: { width: 390, height: 844 } })));
  const [donor, org, volunteer, admin] = await Promise.all(contexts.map(context => context.newPage()));
  const errors: string[] = [];
  for (const page of [donor, org, volunteer, admin]) page.on('pageerror', error => errors.push(error.message));
  try {
    for (const [page, role] of [[donor, 'DONOR'], [org, 'ORPHANAGE'], [volunteer, 'VOLUNTEER'], [admin, 'ADMIN']] as const) await login(page, role);
    // Update an actual profile and verify persistence independently from a donation address.
    const profile = (await command(donor, '/me/profile')).data;
    expect((await command(donor, '/me/profile', 'PATCH', { address: 'Synthetic profile kitchen', adultContact: '9876543210' })).status).toBe(200);
    expect((await command(donor, '/me/profile')).data.address).toBe('Synthetic profile kitchen');
    await donor.goto('/donor/create-donation', { waitUntil: 'domcontentloaded' });
    await donor.getByLabel('Food description', { exact: true }).fill('Synthetic donor workflow meal');
    await donor.getByLabel('Quantity (servings)', { exact: true }).fill('4');
    await donor.getByLabel('Preparation time', { exact: true }).fill(localInput(new Date(Date.now() - 60000)));
    await donor.getByLabel('Declared use-by', { exact: true }).fill(localInput(new Date(Date.now() + 3600000)));
    await donor.getByLabel('Storage history', { exact: true }).fill('Synthetic refrigerated transport; supervised manual inspection required');
    await expect(donor.getByLabel('Pickup address', { exact: true })).toHaveValue('Synthetic profile kitchen', ready);
    const published = donor.waitForResponse(response => response.url().endsWith('/api/v1/donations') && response.request().method() === 'POST', { timeout: 35000 });
    await donor.getByRole('button', { name: 'Publish donation', exact: true }).click();
    const publication = await published;
    expect(publication.status()).toBe(201);
    const lot = (await publication.json()).data;
    // Changing this lot's pickup must not overwrite the saved profile.
    expect((await command(donor, `/donations/${lot.id}`, 'PATCH', { expectedVersion: lot.version, pickupAddress: 'Synthetic donation entrance' })).status).toBe(200);
    expect((await command(donor, '/me/profile')).data.address).toBe('Synthetic profile kitchen');
    await org.goto(`/orphanage/donations/${lot.id}`, { waitUntil: 'domcontentloaded' });
    await org.getByRole('button', { name: 'Request food', exact: true }).click();
    const reserved = org.waitForResponse(response => response.url().endsWith(`/donations/${lot.id}/requests`) && response.request().method() === 'POST', { timeout: 35000 });
    await org.getByRole('button', { name: 'Confirm food request', exact: true }).click();
    const reservation = await reserved;
    expect(reservation.status()).toBe(201);
    const id = (await reservation.json()).data.deliveryId as string;
    expect((await command(volunteer, '/volunteers/me/availability', 'PATCH', { available: true })).status).toBe(200);
    await volunteer.goto(`/volunteer/tasks?taskId=${id}`, { waitUntil: 'domcontentloaded' });
    await volunteer.getByRole('region', { name: 'Selected task' }).getByRole('button', { name: 'Review and claim' }).click();
    await volunteer.getByRole('button', { name: 'Confirm claim', exact: true }).click();
    await expect(volunteer).toHaveURL(new RegExp('/volunteer/delivery'), ready);
    await donor.goto('/donor/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(donor.getByRole('link', { name: 'Track Delivery', exact: true })).toBeVisible(ready);
    for (const width of [320, 360, 375, 390, 412, 430, 768, 1440]) {
      await donor.setViewportSize({ width, height: 844 });
      await expect.poll(() => donor.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      expect(await donor.locator('.fg-delivery-summary-progress > li').count()).toBe(5);
    }
    await donor.setViewportSize({ width: 390, height: 844 });
    await donor.screenshot({ path: info.outputPath('after-active-dashboard-390.png'), fullPage: true });
    await donor.goto(`/donor/deliveries/${id}`, { waitUntil: 'domcontentloaded' });
    await org.goto(`/orphanage/deliveries/${id}`, { waitUntil: 'domcontentloaded' });
    await volunteer.getByRole('button', { name: 'Head to pickup', exact: true }).click();
    await volunteer.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await contexts[2].grantPermissions(['geolocation']);
    await contexts[2].setGeolocation({ latitude: 12.001, longitude: 77.001, accuracy: 5 });
    await volunteer.getByRole('button', { name: 'Start sharing location', exact: true }).click();
    await expect(donor.getByText(/Live GPS ·/)).toBeVisible(ready);
    expect((await command(donor, `/deliveries/${id}/location`)).data.lat).toBe(12.001);
    await donor.screenshot({ path: info.outputPath('after-live-tracking-390.png'), fullPage: true });
    for (const text of ['I verified the donor and food', 'I inspected the packaging', 'The packaging is intact', 'I manually checked the food, storage history and packaging for safety before pickup']) await volunteer.getByLabel(text, { exact: true }).check();
    await volunteer.getByRole('button', { name: 'Confirm pickup', exact: true }).click();
    await volunteer.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(async () => (await command(donor, `/deliveries/${id}`)).data.status, ready).toBe('PICKED_UP');
    const holdKey = crypto.randomUUID();
    for (let attempt = 0; attempt < 2; attempt++) expect((await command(org, `/deliveries/${id}/hold`, 'POST', { reason: 'Synthetic packaging review' }, holdKey)).status).toBe(200);
    expect((await command(volunteer, `/deliveries/${id}/transit`, 'POST', {})).status).toBe(409);
    const held = (await command(donor, `/deliveries/${id}`)).data;
    expect(held.timeline.filter((event: { to_state: string }) => event.to_state === 'HOLD')).toHaveLength(1);
    await admin.goto(`/admin/deliveries/${id}`, { waitUntil: 'domcontentloaded' });
    await admin.getByLabel('Inspection', { exact: true }).fill('Synthetic manual inspection completed');
    await admin.getByLabel('Disposition', { exact: true }).fill('Packaging concern resolved; resume from pickup');
    await admin.getByRole('button', { name: 'Resume delivery', exact: true }).click();
    await expect.poll(async () => (await command(donor, `/deliveries/${id}`)).data.status, ready).toBe('PICKED_UP');
    await volunteer.getByRole('button', { name: 'Start transit', exact: true }).click();
    await volunteer.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await org.getByLabel('Recipient food safety inspection', { exact: true }).fill('Synthetic recipient inspection completed');
    await org.getByLabel('I received and manually inspected the food and packaging', { exact: true }).check();
    await org.getByRole('button', { name: 'Generate delivery OTP', exact: true }).click();
    const otp = org.getByLabel('Recipient delivery OTP', { exact: true });
    await expect(otp).toBeVisible(ready);
    await volunteer.getByLabel('Delivery OTP', { exact: true }).fill((await otp.innerText()).trim());
    await volunteer.getByLabel('Handover inspection', { exact: true }).fill('Synthetic full-lot handover inspected');
    await volunteer.getByLabel('I handed over the food and completed manual food safety checks', { exact: true }).check();
    await volunteer.getByRole('button', { name: 'Verify OTP and mark delivered', exact: true }).click();
    await expect.poll(async () => (await command(donor, `/deliveries/${id}`)).data.status, ready).toBe('DELIVERED');
    const completed = (await command(donor, `/deliveries/${id}`)).data;
    expect(completed.progress.steps.every((step: { state: string }) => step.state === 'completed')).toBe(true);
    expect((await command(donor, '/deliveries?view=tracking')).data.some((row: { id: string }) => row.id === id)).toBe(false);
    expect((await command(donor, '/deliveries?view=history')).data.some((row: { id: string }) => row.id === id)).toBe(true);
    expect((await command(donor, `/deliveries/${id}/location`)).status).toBe(409);
    expect((await command(donor, '/me/profile')).data.servicePoint).toEqual(profile.servicePoint);
    await donor.goto('/account/profile/edit', { waitUntil: 'domcontentloaded' });
    await donor.getByLabel('Display name', { exact: true }).fill('Synthetic updated donor');
    await donor.getByRole('button', { name: 'Save profile', exact: true }).click();
    await expect(donor).toHaveURL('/account/profile', ready);
    expect((await command(donor, '/me/profile')).data.displayName).toBe('Synthetic updated donor');
    expect(errors).toEqual([]);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('Donor overhaul sessions: refresh, individual revocation, other-session sign-out and permissions', async ({ browser }) => {
  test.setTimeout(240000);
  const first = await browser.newContext();
  const second = await browser.newContext();
  const donor = await first.newPage();
  const other = await second.newPage();
  try {
    await login(donor, 'DONOR'); await login(other, 'DONOR');
    const initial = (await command(donor, '/me/sessions')).data;
    expect(initial.filter((session: { current: boolean }) => session.current)).toHaveLength(1);
    expect(initial.find((session: { current: boolean }) => session.current).userAgent).toContain('Edg/');
    for (let attempt = 0; attempt < 3; attempt++) await donor.evaluate(async () => { const path = '/src/auth/api.ts'; await (await import(path)).refreshSession(); });
    expect((await command(donor, '/me/sessions')).data.length).toBe(initial.length);
    await donor.goto('/account/profile', { waitUntil: 'domcontentloaded' });
    await donor.getByRole('button', { name: 'Security', exact: true }).click();
    await expect(donor.getByText('This browser · Current session', { exact: true })).toBeVisible(ready);
    await donor.getByRole('button', { name: 'Sign out all other sessions', exact: true }).click();
    await donor.getByRole('button', { name: 'Confirm sign out other sessions', exact: true }).click();
    await expect.poll(async () => (await command(donor, '/me/sessions')).data.length, ready).toBe(1);
    expect((await command(donor, '/me')).status).toBe(200);
    await other.reload({ waitUntil: 'domcontentloaded' });
    await expect(other).toHaveURL('/login', ready);
    await login(other, 'DONOR');
    const sessions = (await command(donor, '/me/sessions')).data;
    const target = sessions.find((session: { current: boolean }) => !session.current);
    expect((await command(donor, `/me/sessions/${target.id}`, 'DELETE')).status).toBe(204);
    expect((await command(donor, '/me')).status).toBe(200);
    await other.reload({ waitUntil: 'domcontentloaded' }); await expect(other).toHaveURL('/login', ready);
    await first.grantPermissions(['geolocation']);
    await donor.getByRole('button', { name: 'Privacy', exact: true }).click();
    await expect(donor.getByText(/Browser permission: granted/)).toBeVisible(ready);
    await expect(donor.getByRole('button', { name: 'Location allowed', exact: true })).toBeDisabled();
    await first.clearPermissions();
    await donor.getByRole('button', { name: 'Profile', exact: true }).click();
    await donor.getByRole('button', { name: 'Privacy', exact: true }).click();
    await expect(donor.getByText(/Browser permission: prompt/)).toBeVisible(ready);
  } finally { await first.close(); await second.close(); }
});
