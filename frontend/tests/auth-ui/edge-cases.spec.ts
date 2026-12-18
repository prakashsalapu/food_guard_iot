import { expect, test } from '@playwright/test';
import { contrastIssues } from '../accessibility';

test('long donor names, descriptions, storage history and large quantities remain usable at seven widths', async ({ page }) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const user = { id, role: 'DONOR', approval: 'APPROVED', verified: true, policyAccepted: true };
  const displayName = 'Participant'.repeat(14).slice(0, 160);
  let loggedIn = false;
  const description = 'DonationDescription'.repeat(250);
  const food = { id, category: 'RICE_BIRYANI', description, quantity: '999999999', unit: 'KG',
    allergens: ['UNKNOWN'], foodTags: [], storageHistory: 'Declared storage history. '.repeat(180),
    preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3600000).toISOString(),
    pickupPoint: { lat: 12, lng: 77 }, pickupAddress: 'Synthetic pickup', status: 'AVAILABLE', version: 1, photoId: null };
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'synthetic-csrf' } } });
    if (path.endsWith('/auth/refresh')) return loggedIn ? route.fulfill({ json: { data: { user, accessToken: 'synthetic-token', csrfToken: 'synthetic-csrf' } } }) : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Synthetic session' } });
    if (path.endsWith('/auth/login')) { loggedIn = true; return route.fulfill({ json: { data: { user, accessToken: 'synthetic-token', csrfToken: 'synthetic-csrf' } } }); }
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
    if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName, adultContact: '9000000000', address: 'Synthetic address', servicePoint: { lat: 12, lng: 77 }, capacities: [], available: false } } });
    if (path.endsWith('/notifications')) return route.fulfill({ json: { data: { items: [], unread: 0, nextCursor: null } } });
    if (path.endsWith('/donations/summary')) return route.fulfill({ json: { data: url.searchParams.has('groupBy') ? [{ category: 'RICE_BIRYANI', count: 1 }] : [{ unit: 'KG', status: 'AVAILABLE', lots: 1, quantity: food.quantity }] } });
    if (path.endsWith('/donations')) { await new Promise(resolve => setTimeout(resolve, 600)); return route.fulfill({ json: { data: [food], nextCursor: null } }); }
    if (path.endsWith('/donations/' + id)) return route.fulfill({ json: { data: food } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill('synthetic@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic-passphrase-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/donor/dashboard');
  await expect(page.locator('.food-recent-grid')).toContainText(description);
  for (const path of ['/donor/dashboard', '/donor/donations/' + id, '/account/profile']) {
    await page.goto(path);
    await expect(page).toHaveURL(path);
    await page.locator(path === '/account/profile' ? '.fg-profile-identity' : path === '/donor/dashboard' ? '.food-recent-grid' : '.food-display--details').waitFor();
    for (const width of [320, 375, 390, 440, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${width}`).toBe(true);
      expect(await contrastIssues(page), `${path} contrast at ${width}`).toEqual([]);
    }
  }
});
