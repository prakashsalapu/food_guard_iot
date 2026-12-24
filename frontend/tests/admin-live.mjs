/* global process, console */
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { URL } from 'node:url';
import { assertIsolatedBrowserServer } from '../../backend/scripts/test-environment.mjs';

await assertIsolatedBrowserServer();
assert(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD, 'Admin credentials are unavailable.');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    return ['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '5084' ? route.continue() : route.abort();
  });
  await page.goto('http://localhost:5184/admin/login');
  await page.getByRole('heading', { name: 'Administrator sign in' }).waitFor();
  await page.getByLabel('Admin email').fill(process.env.ADMIN_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in to administration' }).click();
  await page.waitForURL('**/admin/dashboard', { timeout: 15000 });
  await page.getByText('Registered users', { exact: true }).waitFor();
  await page.reload();
  await page.waitForURL('**/admin/dashboard', { timeout: 15000 });
  await page.getByText('Food donations', { exact: true }).first().waitFor();
  await page.goto('http://localhost:5184/admin/users');
  await page.getByRole('heading', { name: 'User management' }).waitFor();
  await page.goto('http://localhost:5184/admin/donations');
  await page.getByRole('heading', { name: 'Food donations' }).waitFor();
  await page.goto('http://localhost:5184/admin/requests');
  await page.getByRole('heading', { name: 'Food requests' }).waitFor();
  await page.goto('http://localhost:5184/admin/deliveries');
  await page.getByRole('heading', { name: 'Deliveries' }).waitFor();
  await page.goto('http://localhost:5184/admin/devices');
  await page.getByRole('heading', { name: /Device/i }).first().waitFor();
  await page.goto('http://localhost:5184/admin/dashboard');
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.waitForURL('**/admin/login', { timeout: 15000 });
  console.log(JSON.stringify({ login: true, dashboard: true, refresh: true, users: true, donations: true, requests: true, deliveries: true, devices: true, logout: true }));
} finally {
  await browser.close();
}
