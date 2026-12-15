/* global process, console */
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config({ path: '../backend/.env', quiet: true });
assert(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD, 'Admin credentials are unavailable.');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto('http://localhost:5173/admin/login');
  await page.getByRole('heading', { name: 'Administrator sign in' }).waitFor();
  await page.getByLabel('Admin email').fill(process.env.ADMIN_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign in to administration' }).click();
  await page.waitForURL('**/admin/dashboard', { timeout: 15000 });
  await page.getByText('Registered users', { exact: true }).waitFor();
  await page.reload();
  await page.waitForURL('**/admin/dashboard', { timeout: 15000 });
  await page.getByText('Food donations', { exact: true }).first().waitFor();
  await page.goto('http://localhost:5173/admin/users');
  await page.getByRole('heading', { name: 'User management' }).waitFor();
  await page.goto('http://localhost:5173/admin/donations');
  await page.getByRole('heading', { name: 'Food donations' }).waitFor();
  await page.goto('http://localhost:5173/admin/requests');
  await page.getByRole('heading', { name: 'Food requests' }).waitFor();
  await page.goto('http://localhost:5173/admin/deliveries');
  await page.getByRole('heading', { name: 'Deliveries' }).waitFor();
  await page.goto('http://localhost:5173/admin/devices');
  await page.getByRole('heading', { name: /Device/i }).first().waitFor();
  await page.goto('http://localhost:5173/admin/dashboard');
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.waitForURL('**/admin/login', { timeout: 15000 });
  console.log(JSON.stringify({ login: true, dashboard: true, refresh: true, users: true, donations: true, requests: true, deliveries: true, devices: true, logout: true }));
} finally {
  await browser.close();
}
