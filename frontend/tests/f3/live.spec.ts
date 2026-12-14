import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
config({ path: process.env.FG_TEST_CREDENTIAL_PATH || new URL('../../../backend/.env.f3b.local', import.meta.url).pathname.replace(/^\/(?:[A-Z]:)/, m => m.slice(1)), quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<string,string>;
const password = process.env.FG_TEST_PASSWORD || '';
async function login(page: Page, role: string) {
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill(accounts[role]);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
}
test('F3 live three-role notifications', async ({ browser }) => {
  const contexts = await Promise.all([0,1,2].map(() => browser.newContext({ baseURL: 'http://localhost:5173' })));
  const [donor, volunteer, orphanage] = await Promise.all(contexts.map(c => c.newPage()));
  try {
    await login(donor,'DONOR'); await login(volunteer,'VOLUNTEER'); await login(orphanage,'ORPHANAGE');
    async function unread(page: Page) {
      const response = page.waitForResponse(r => r.url().endsWith('/api/v1/notifications') && r.request().method() === 'GET');
      await page.reload();
      return (await (await response).json()).data.unread as number;
    }
    const donorUnread = await unread(donor);
    const volunteerUnread = await unread(volunteer);
    const reloadedInbox = orphanage.waitForResponse(r => r.url().endsWith('/api/v1/notifications') && r.request().method() === 'GET');
    await orphanage.reload();
    const initialUnread = (await (await reloadedInbox).json()).data.unread as number;
    await expect(orphanage.getByRole('button', { name: `Notifications, ${initialUnread} unread` })).toBeVisible({ timeout: 20000 });
    await donor.goto('/donor/create-donation');
    await donor.getByLabel('Food description').fill('F4 synthetic lentil tray');
    await donor.getByLabel('Lot quantity').fill('4');
    await donor.getByLabel('Preparation time').fill(new Date(Date.now()-3600000).toISOString().slice(0,16));
    await donor.getByLabel('Declared use-by').fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
    await donor.getByLabel('Allergens', { exact: true }).fill('UNKNOWN');
    await donor.getByLabel('Storage history').fill('Synthetic refrigerated storage');
    await donor.getByLabel('Pickup address').fill('F4 synthetic pickup');
    await donor.getByRole('button', { name: 'Use registered location' }).click();
    const published = donor.waitForResponse(r => r.url().endsWith('/api/v1/donations') && r.request().method() === 'POST');
    await donor.getByRole('button', { name: 'Publish donation' }).click();
    const response = await published;
    expect(response.status()).toBe(201);
    const lot = (await response.json()).data.id as string;
    await expect(orphanage.getByRole('button', { name: `Notifications, ${initialUnread + 1} unread` })).toBeVisible({ timeout: 20000 });
    await orphanage.getByRole('button', { name: /Notifications/ }).click();
    await expect(orphanage.getByRole('button', { name: /Food available nearby/ }).first()).toBeVisible();
    await orphanage.getByRole('button', { name: /Notifications/ }).click();
    await orphanage.goto('/orphanage/nearby');
    const discovered = orphanage.locator(`a[href="/orphanage/donations/${lot}"]`);
    for (let page = 0; page < 20 && await discovered.count() === 0; page++) {
      const more = orphanage.getByRole('button', { name: 'Load more' });
      if (!await more.isVisible()) break;
      const loaded = orphanage.locator('a[href^="/orphanage/donations/"]').count();
      const request = orphanage.waitForResponse(r => r.url().includes('/api/v1/donations?') && r.request().method() === 'GET');
      await more.click();
      await request;
      await expect.poll(async () => await orphanage.locator('a[href^="/orphanage/donations/"]').count()).toBeGreaterThan(await loaded);
    }
    await expect(discovered).toBeVisible();
    await discovered.click();
    await expect(orphanage).toHaveURL(`/orphanage/donations/${lot}`);
    await orphanage.getByRole('button', { name: 'Request full lot' }).click();
    const reserved = orphanage.waitForResponse(r => r.url().endsWith(`/api/v1/donations/${lot}/requests`) && r.request().method() === 'POST');
    await orphanage.getByRole('button', { name: 'Confirm request full lot' }).click();
    const reservation = await reserved;
    expect(reservation.status()).toBe(201);
    const deliveryId = (await reservation.json()).data.deliveryId as string;
    await expect(donor.getByRole('button', { name: `Notifications, ${donorUnread + 1} unread` })).toBeVisible({ timeout: 20000 });
    await expect(volunteer.getByRole('button', { name: `Notifications, ${volunteerUnread + 1} unread` })).toBeVisible({ timeout: 20000 });
    await donor.reload();
    await expect(donor.getByRole('button', { name: `Notifications, ${donorUnread + 1} unread` })).toBeVisible({ timeout: 20000 });
    await donor.getByRole('button', { name: /Notifications/ }).click();
    await donor.getByRole('button', { name: 'Mark all read' }).click();
    await expect(donor.getByRole('button', { name: /Notifications, 0 unread/ })).toBeVisible();
    await volunteer.getByRole('button', { name: /Notifications/ }).click();
    await expect(volunteer.getByText('Delivery task nearby').first()).toBeVisible();
    const taskResponse = volunteer.waitForResponse(r => r.url().includes('/api/v1/deliveries?') && r.request().method() === 'GET');
    await volunteer.goto('/volunteer/tasks');
    const tasks = (await (await taskResponse).json()).data as Array<{id:string}>;
    const position = tasks.findIndex(task => task.id === deliveryId);
    expect(position).toBeGreaterThanOrEqual(0);
    await volunteer.getByRole('button', { name: 'Review and claim' }).nth(position).click();
    const claimed = volunteer.waitForResponse(r => /\/api\/v1\/deliveries\/[0-9a-f-]+\/claim$/.test(r.url()) && r.request().method() === 'POST');
    await volunteer.getByRole('button', { name: 'Confirm claim' }).click();
    const claimResponse = await claimed;
    expect(claimResponse.status()).toBe(200);
    expect(claimResponse.url()).toContain(`/deliveries/${deliveryId}/claim`);
    await expect(donor.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible({ timeout: 20000 });
  } finally { await Promise.all(contexts.map(c => c.close())); }
});
