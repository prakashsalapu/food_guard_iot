import { test, expect, type Page } from '@playwright/test';
import { config } from 'dotenv';
config({ path: new URL('../../../backend/.env.f3b.local', import.meta.url).pathname.replace(/^\/(?:[A-Z]:)/, m => m.slice(1)), quiet: true });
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
    await expect(orphanage.getByRole('button', { name: /Notifications, [1-9]/ })).toBeVisible({ timeout: 15000 });
    await orphanage.getByRole('button', { name: /Notifications/ }).click();
    const marked = orphanage.waitForResponse(r => r.url().endsWith('/api/v1/notifications/read-all') && r.request().method() === 'POST');
    await orphanage.getByRole('button', { name: 'Mark all read' }).click();
    expect((await marked).status()).toBe(200);
    const reloadedInbox = orphanage.waitForResponse(r => r.url().endsWith('/api/v1/notifications') && r.request().method() === 'GET');
    await orphanage.reload();
    expect((await (await reloadedInbox).json()).data.unread).toBe(0);
    await expect(orphanage.getByRole('button', { name: /Notifications, 0 unread/ })).toBeVisible({ timeout: 20000 });
    await donor.goto('/donor/create-donation');
    await donor.getByLabel('Food description').fill('F3 synthetic lentil tray');
    await donor.getByLabel('Lot quantity').fill('4');
    await donor.getByLabel('Preparation time').fill(new Date(Date.now()-3600000).toISOString().slice(0,16));
    await donor.getByLabel('Declared use-by').fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
    await donor.getByLabel('Allergens', { exact: true }).fill('UNKNOWN');
    await donor.getByLabel('Storage history').fill('Synthetic refrigerated storage');
    await donor.getByLabel('Pickup address').fill('F3 synthetic pickup');
    await donor.getByRole('button', { name: 'Use registered location' }).click();
    const published = donor.waitForResponse(r => r.url().endsWith('/api/v1/donations') && r.request().method() === 'POST');
    await donor.getByRole('button', { name: 'Publish donation' }).click();
    const response = await published;
    expect(response.status()).toBe(201);
    const lot = (await response.json()).data.id as string;
    await expect(orphanage.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible({ timeout: 20000 });
    await orphanage.getByRole('button', { name: /Notifications/ }).click();
    await expect(orphanage.getByRole('button', { name: /Food available nearby/ }).first()).toBeVisible();
    await orphanage.getByRole('button', { name: /Food available nearby/ }).first().click();
    await expect(orphanage).toHaveURL(`/orphanage/donations/${lot}`);
    await orphanage.getByRole('button', { name: 'Request full lot' }).click();
    await orphanage.getByRole('button', { name: 'Confirm request full lot' }).click();
    await expect(orphanage).toHaveURL(/\/orphanage\/requests\//);
    await expect(donor.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible({ timeout: 20000 });
    await expect(volunteer.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible({ timeout: 20000 });
    await donor.reload();
    await expect(donor.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible();
    await donor.getByRole('button', { name: /Notifications/ }).click();
    await donor.getByRole('button', { name: 'Mark all read' }).click();
    await expect(donor.getByRole('button', { name: /Notifications, 0 unread/ })).toBeVisible();
    await volunteer.getByRole('button', { name: /Notifications/ }).click();
    await expect(volunteer.getByText('Delivery task nearby')).toBeVisible();
  } finally { await Promise.all(contexts.map(c => c.close())); }
});
