import { test, expect } from '@playwright/test';
import { config } from 'dotenv';

config({ path: process.env.FG_TEST_CREDENTIAL_PATH || new URL('../../../backend/.env.f4.local', import.meta.url).pathname.replace(/^\/(?:[A-Z]:)/, m => m.slice(1)), quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<string,string>;
const password = process.env.FG_TEST_PASSWORD || '';

test('F4 reconnect restores missed nearby notification without page refresh', async ({ browser }) => {
  const donorContext = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const orphanageContext = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const donor = await donorContext.newPage();
  const orphanage = await orphanageContext.newPage();
  try {
    for (const [page, role] of [[donor, 'DONOR'], [orphanage, 'ORPHANAGE']] as const) {
      await page.goto('/login');
      await page.getByLabel('Email address', { exact: true }).fill(accounts[role]);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    }
    await orphanage.goto('/orphanage/nearby');
    const inbox = orphanage.waitForResponse(r => r.url().endsWith('/api/v1/notifications') && r.request().method() === 'GET');
    await orphanage.reload();
    const baseline = (await (await inbox).json()).data.unread as number;
    await expect(orphanage.getByRole('button', { name: `Notifications, ${baseline} unread` })).toBeVisible();
    await orphanageContext.setOffline(true);
    await donor.goto('/donor/create-donation');
    await donor.getByLabel('Food description').fill('F4 synthetic reconnect lot');
    await donor.getByLabel('Lot quantity').fill('4');
    await donor.getByLabel('Preparation time').fill(new Date(Date.now()-3600000).toISOString().slice(0,16));
    await donor.getByLabel('Declared use-by').fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
    await donor.getByLabel('Allergens', { exact: true }).fill('UNKNOWN');
    await donor.getByLabel('Storage history').fill('Synthetic refrigerated storage');
    await donor.getByLabel('Pickup address').fill('F4 synthetic reconnect pickup');
    await donor.getByRole('button', { name: 'Use registered location' }).click();
    const publication = donor.waitForResponse(r => r.url().endsWith('/api/v1/donations') && r.request().method() === 'POST');
    await donor.getByRole('button', { name: 'Publish donation' }).click();
    expect((await publication).status()).toBe(201);
    await orphanageContext.setOffline(false);
    await expect(orphanage.getByRole('button', { name: `Notifications, ${baseline + 1} unread` })).toBeVisible({ timeout: 45000 });
  } finally {
    await Promise.all([donorContext.close(), orphanageContext.close()]);
  }
});
