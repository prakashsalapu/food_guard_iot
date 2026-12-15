import { expect, test } from '@playwright/test';

const roles = ['DONOR', 'VOLUNTEER', 'ORPHANAGE', 'ADMIN'] as const;
for (const role of roles) {
  test(`UI-03 ${role} dashboard renders and reflows`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const user = { id: 'a0000000-0000-4000-8000-000000000001', role, approval: 'APPROVED', verified: true };
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
      if (path.endsWith('/auth/refresh')) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session' } });
      if (path.endsWith('/auth/login')) return route.fulfill({ json: { data: { accessToken: 'test-access', csrfToken: 'test-csrf', user } } });
      if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Synthetic participant', adultContact: 'Synthetic contact', address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false } } });
      if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
      if (path.endsWith('/donations/summary')) return route.fulfill({ json: { data: [] } });
      return route.fulfill({ json: { data: [], nextCursor: null } });
    });
    await page.goto('/login');
    await page.getByLabel('Email address', { exact: true }).fill('synthetic@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill('Synthetic-passphrase-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Synthetic participant');
    await expect(page.locator('.fg-stat, .fg-metric')).toHaveCount(role === 'ADMIN' ? 10 : 4);
    if (role === 'DONOR') {
      await expect(page.getByRole('heading', { name: 'Donation overview' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Food types donated' })).toBeVisible();
    }
    if (role === 'VOLUNTEER') {
      await expect(page.getByRole('heading', { name: "Today's tasks" })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Active route and map' })).toBeVisible();
    }
    if (role === 'ORPHANAGE') {
      await expect(page.getByRole('heading', { name: 'Food category insights' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Received donations', exact: true })).toBeVisible();
    }
    await page.screenshot({ path: `test-results/auth-ui/${role.toLowerCase()}-desktop.png`, fullPage: true });
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.locator('.fg-shell')).toHaveClass(/is-collapsed/);
    for (const width of [360, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close navigation' }).click();
    await page.screenshot({ path: `test-results/auth-ui/${role.toLowerCase()}-mobile.png`, fullPage: true });
    expect(pageErrors).toEqual([]);
    if (role === 'DONOR') {
      await page.setViewportSize({ width: 1280, height: 844 });
      await page.getByRole('combobox', { name: 'Find a workspace page' }).fill('My donations');
      await page.getByRole('combobox', { name: 'Find a workspace page' }).press('Enter');
      await expect(page).toHaveURL('/donor/donations');
      await expect(page.getByRole('heading', { name: 'My donations' })).toBeVisible();
      await expect(page.getByText('No matching donations')).toBeVisible();
      expect(pageErrors).toEqual([]);
    }
    if (role === 'ORPHANAGE') {
      await page.setViewportSize({ width: 1280, height: 844 });
      await page.locator('a[href="/orphanage/nearby"]:visible').first().click();
      await expect(page.getByRole('heading', { name: 'Available nearby food' })).toBeVisible();
      await expect(page.getByText('No matching donations')).toBeVisible();
      await page.locator('a[href="/orphanage/requests"]:visible').first().click();
      await expect(page.getByRole('heading', { name: 'My requests' })).toBeVisible();
      await expect(page.getByText('No matching requests')).toBeVisible();
      expect(pageErrors).toEqual([]);
    }
  });
}

test('unverified volunteer remains on account status and can refresh verification', async ({ page }) => {
  let verified = false;
  let loggedIn = false;
  const user = () => ({ id: 'a0000000-0000-4000-8000-000000000001', role: 'VOLUNTEER', approval: 'PENDING', verified });
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
    if (path.endsWith('/auth/refresh')) return loggedIn ? route.fulfill({ json: { data: { accessToken: 'test-access', csrfToken: 'test-csrf', user: user() } } }) : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session' } });
    if (path.endsWith('/auth/login')) { loggedIn = true; return route.fulfill({ json: { data: { accessToken: 'test-access', csrfToken: 'test-csrf', user: user() } } }); }
    if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Synthetic volunteer', adultContact: 'Synthetic contact', address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false } } });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user() } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill('pending@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic-passphrase-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/account/status');
  await expect(page.getByRole('heading', { name: 'Email verification pending' })).toBeVisible();
  await page.goto('/volunteer/dashboard');
  await expect(page).toHaveURL('/account/status');
  verified = true;
  await page.getByRole('button', { name: 'Check account status' }).click();
  await expect(page).toHaveURL('/volunteer/dashboard');
});

test('verified pending donor enters the dashboard when the development API grants operational access', async ({ page }) => {
  const user = { id: 'a0000000-0000-4000-8000-000000000001', role: 'DONOR', approval: 'PENDING', verified: true, operational: true };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
    if (path.endsWith('/auth/refresh')) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session' } });
    if (path.endsWith('/auth/login')) return route.fulfill({ json: { data: { accessToken: 'test-access', csrfToken: 'test-csrf', user } } });
    if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Synthetic donor', adultContact: 'Synthetic contact', address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false } } });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
    if (path.endsWith('/donations/summary')) return route.fulfill({ json: { data: [] } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill('synthetic@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Synthetic-passphrase-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/donor/dashboard');
  await expect(page.getByRole('heading', { name: 'Donation overview' })).toBeVisible();
});

for (const role of ['DONOR', 'VOLUNTEER', 'ORPHANAGE'] as const) {
  test(`${role} dashboard renders an actual chart from API records`, async ({ page }) => {
    const user = { id: 'a0000000-0000-4000-8000-000000000001', role, approval: 'APPROVED', verified: true };
    const donation = { id: 'b0000000-0000-4000-8000-000000000001', category: 'COOKED', description: 'Synthetic meal lot', quantity: '12', unit: 'SERVING', allergens: [], storageHistory: 'Synthetic fixture', preparedAt: '2026-12-14T08:00:00Z', useBy: '2026-12-15T08:00:00Z', status: 'AVAILABLE', version: 1, photoId: null };
    const delivered = { id: 'c0000000-0000-4000-8000-000000000001', category: 'COOKED', quantity: '12', unit: 'SERVING', status: 'DELIVERED', version: 1, useBy: '2026-12-15T08:00:00Z', distanceM: null, createdAt: '2026-12-14T08:00:00Z' };
    await page.route('**/api/**', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
      if (path.endsWith('/auth/refresh')) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session' } });
      if (path.endsWith('/auth/login')) return route.fulfill({ json: { data: { accessToken: 'test-access', csrfToken: 'test-csrf', user } } });
      if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Synthetic participant', adultContact: 'Synthetic contact', address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false } } });
      if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
      if (path.endsWith('/donations/summary')) return route.fulfill({ json: { data: [{ unit: 'SERVING', status: 'AVAILABLE', lots: 1, quantity: '12' }] } });
      if (path.endsWith('/donations')) return route.fulfill({ json: { data: [donation], nextCursor: null } });
      if (path.endsWith('/deliveries') && url.searchParams.get('view') === 'history') return route.fulfill({ json: { data: [delivered], nextCursor: null } });
      return route.fulfill({ json: { data: [], nextCursor: null } });
    });
    await page.goto('/login');
    await page.getByLabel('Email address', { exact: true }).fill('synthetic@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill('Synthetic-passphrase-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    await expect(page.locator('.fg-chart svg').first()).toBeVisible();
  });
}
