import { expect, test } from '@playwright/test';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

config({ path: process.env.FG_TEST_CREDENTIAL_PATH || fileURLToPath(new URL('../../../backend/.env.final.local', import.meta.url)), quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<string, string>;
const password = process.env.FG_TEST_PASSWORD || '';

test('donor dashboard opens the paginated donations list without a query-cache crash', async ({ page }) => {
  const errors: string[] = [];
  const notificationFailures: number[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (new URL(response.url()).pathname === '/api/v1/notifications' && response.status() !== 200)
      notificationFailures.push(response.status());
  });
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill(accounts.DONOR);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/donor/dashboard');
  await page.getByRole('link', { name: 'View My Donations' }).click();
  await expect(page.getByRole('heading', { name: 'My donations' })).toBeVisible();
  await expect(page.locator('a[href^="/donor/donations/"]').first()).toBeVisible({ timeout: 20000 });
  const inbox = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/notifications');
  await page.reload();
  expect((await inbox).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'My donations' })).toBeVisible();
  await page.getByRole('button', { name: /Notifications, \d+ unread/ }).click();
  await expect(page.getByRole('button', { name: 'Mark all read' })).toBeVisible();
  await expect(page.locator('.fg-notification-menu [role="alert"]')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(notificationFailures).toEqual([]);
});
