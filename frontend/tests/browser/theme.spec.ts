import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
  test(`${theme} landing feature previews use theme colors`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(value => localStorage.setItem('foodguard-theme', value), theme);
    await page.route('**/api/**', route => route.fulfill({ status: 204, body: '' }));
    await page.goto('/');
    const map = page.locator('.home-feature-discovery .home-map-drawing > rect').first();
    await expect(map).toHaveCSS('fill', theme === 'dark' ? 'rgb(29, 39, 32)' : 'rgb(237, 241, 233)');
    if (theme === 'dark') {
      await expect(page.locator('.home-mini-sensors')).toHaveCSS('background-color', 'rgb(18, 20, 18)');
      await expect(page.locator('.home-mini-status')).toHaveCSS('background-color', 'rgb(32, 59, 41)');
      await expect(page.locator('.home-mini-status')).toHaveCSS('color', 'rgb(143, 212, 165)');
      await expect(page.locator('.home-mini-task > span').first()).toHaveCSS('border-bottom-color', 'rgb(48, 54, 48)');
    }
  });
}

test('dark landing navigation matches the sidebar gradient before and after scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await page.route('**/api/**', route => route.fulfill({ status: 204, body: '' }));
  await page.goto('/');
  const header = page.locator('.home-header');
  await expect(header).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
  await page.evaluate(() => window.scrollTo(0, 200));
  await expect(header).toHaveClass(/is-scrolled/);
  await expect(header).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
});

test('dark startup uses the sidebar gradient before the app loads', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/src/main.tsx', async route => { await gate; await route.continue(); });
  try {
    await page.goto('/login', { waitUntil: 'commit' });
    await expect(page.locator('.fg-startup')).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
  } finally { release(); }
});

test('dark session restoration keeps the sidebar gradient', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/**', async route => {
    if (new URL(route.request().url()).pathname.endsWith('/auth/csrf')) await gate;
    await route.fulfill({ status: 204, body: '' });
  });
  try {
    await page.goto('/donor/dashboard');
    const startup = page.locator('.fg-startup:not([data-bootstrap])');
    await expect(startup).toBeVisible({ timeout: 25000 });
    await expect(startup).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
  } finally { release(); }
});

async function fixtureWorkspace(page: Page, role: string) {
  const id = '10000000-0000-4000-8000-000000000001';
  const user = { id, email: 'fixture@example.invalid', role, approval: 'APPROVED', verified: true, operational: true, policyAccepted: true };
  const profile = { displayName: 'Vikram Example', adultContact: '9876543210', address: 'Fixture address', servicePoint: { lat: 12, lng: 77 }, available: true };
  const food = { id, category: 'FRUITS', description: 'Fixture bananas', quantity: '2', unit: 'KG', foodTags: ['Raw Food'], preparedAt: '2026-12-24T06:00:00Z', useBy: '2027-12-25T06:00:00Z', status: 'AVAILABLE', version: 1, pickupAddress: 'Fixture pickup', photoId: null };
  const totals = { users: 78, donors: 28, volunteers: 27, orphanages: 20, donations: 81, availableDonations: 1, reservedDonations: 2, activeDeliveries: 3, completedDeliveries: 5, cancelledOrRejectedDeliveries: 1, openAlerts: 0, enabledDevices: 0 };
  const requirement = { id, category: 'DAIRY', quantity: '5', unit: 'KG', description: 'Milk and bread', status: 'PENDING', requiredBy: '2099-01-01T12:00:00Z', createdAt: '2026-01-01T10:00:00Z', address: null, lat: null, lng: null, reservationId: null, orphanageName: 'Fixture orphanage', distanceM: 600 };
  const delivery = { id, status: 'DELIVERED', version: 1, description: 'Fixture bananas', category: 'FRUITS', quantity: '2', unit: 'KG', useBy: '2027-12-25T06:00:00Z', createdAt: '2026-12-24T06:00:00Z', distanceM: null };
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let json: unknown = { data: [], nextCursor: null };
    if (path.endsWith('/auth/csrf')) json = { data: { csrfToken: 'fixture' } };
    else if (path.endsWith('/auth/refresh')) json = { data: { user, accessToken: 'fixture', csrfToken: 'fixture' } };
    else if (path.endsWith('/me')) json = { data: user };
    else if (path.endsWith('/me/profile')) json = { data: profile };
    else if (path.endsWith('/notifications')) json = { data: { items: [], unread: 0, nextCursor: null } };
    else if (path.endsWith('/food-requirements')) json = { data: [requirement], nextCursor: null };
    else if (path.endsWith('/admin/overview')) json = { data: { totals, distribution: [{ name: 'Donors', count: 28 }], months: [{ month: 'Dec', donations: 5, deliveries: 3 }], recentDonations: [], recentDeliveries: [], recentUsers: [] } };
    else if (path.endsWith('/admin/users/' + id + '/account-activity')) json = { data: { lastLogin: null, lastLogout: null, totalLogins: 0, total: 0, page: 1, limit: 20, items: [] } };
    else if (path.endsWith('/admin/users/' + id)) json = { data: { id, email: 'fixture@example.invalid', role: 'DONOR', approval: 'APPROVED', verified: true, createdAt: '2026-01-01T00:00:00Z', profile, activity: [], counts: { donations: 0, requests: 0, received: 0, volunteered: 0 } } };
    else if (path.endsWith('/deliveries/summary')) json = { data: { active: 0, activeRequests: 1, completed: 5, categories: [{ category: 'FRUITS', count: 2 }], activity: [{ name: 'Dec', pickups: 3, deliveries: 2 }] } };
    else if (path.endsWith('/deliveries') && role === 'VOLUNTEER' && url.searchParams.get('view') === 'history') json = { data: [delivery], nextCursor: null };
    else if (path.endsWith('/donations/summary')) json = { data: url.searchParams.has('groupBy') ? [{ category: 'FRUITS', count: 2 }] : [{ unit: 'KG', status: 'AVAILABLE', lots: 1, quantity: '2' }] };
    else if (path.endsWith('/donations')) json = { data: [food], nextCursor: null };
    return route.fulfill({ json });
  });
  await page.route('https://accounts.google.com/**', route => route.abort());
}

test('dark admin pagination remains readable and changes pages', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'ADMIN');
  await page.route('**/api/v1/admin/donations**', route => {
    const pageNumber = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    const id = '10000000-0000-4000-8000-000000000001';
    const donation = { id, donorId: id, donorEmail: 'fixture@example.invalid', donorName: null, category: 'FRUITS', description: `Fixture donation page ${pageNumber}`, quantity: '2', unit: 'KG', foodTags: [], preparedAt: '2026-12-24T06:00:00Z', useBy: '2027-12-25T06:00:00Z', pickupAddress: 'Fixture pickup', photoId: null, status: 'AVAILABLE', createdAt: '2026-12-24T06:00:00Z', requests: [] };
    return route.fulfill({ json: { data: [donation], total: 2, page: pageNumber, pages: 2 } });
  });
  await page.goto('/admin/donations');
  await expect(page.getByText('Fixture donation page 1')).toBeVisible();
  const previous = page.getByRole('button', { name: 'Previous' });
  const next = page.getByRole('button', { name: 'Next' });
  await expect(previous).toBeDisabled();
  await expect(previous).toHaveCSS('background-color', 'rgb(18, 20, 18)');
  await expect(previous).toHaveCSS('color', 'rgb(166, 178, 170)');
  await expect(next).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(next).toHaveCSS('color', 'rgb(240, 244, 241)');
  await next.click();
  await expect(page.getByText('Fixture donation page 2')).toBeVisible();
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(page.getByText('Fixture donation page 1')).toBeVisible();
});

test('dark empty notifications use dark surfaces and retain navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'ADMIN');
  await page.goto('/admin/dashboard');
  await page.getByRole('button', { name: /^Notifications,/ }).click();
  await expect(page.getByText('No notifications yet')).toBeVisible();
  const all = page.getByRole('tab', { name: 'All' });
  const unread = page.getByRole('tab', { name: 'Unread' });
  await expect(all).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(all).toHaveCSS('color', 'rgb(143, 212, 165)');
  await expect(unread).toHaveCSS('color', 'rgb(166, 178, 170)');
  await unread.click();
  await expect(unread).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(all).toHaveCSS('color', 'rgb(166, 178, 170)');
  await expect(page.locator('.fg-notification-empty-icon')).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(page.locator('.fg-notification-empty-icon')).toHaveCSS('color', 'rgb(143, 212, 165)');
  const viewAll = page.getByRole('button', { name: 'View all notifications' });
  await expect(viewAll).toHaveCSS('background-color', 'rgb(18, 20, 18)');
  await expect(viewAll).toHaveCSS('color', 'rgb(143, 212, 165)');
  await viewAll.click();
  await expect(page).toHaveURL(/\/admin\/notifications$/);
});

test('notification list remains scrollable without a visible scrollbar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'DONOR');
  await page.route('**/api/v1/notifications**', route => route.fulfill({ json: { data: {
    items: Array.from({ length: 20 }, (_, index) => ({ id: `notification-${index}`, kind: 'delivery-updated', resourceId: '10000000-0000-4000-8000-000000000001', createdAt: '2026-12-25T10:00:00Z', readAt: '2026-12-25T11:00:00Z', content: { title: `Fixture notification ${index}`, description: 'Delivery update' } })),
    unread: 0, nextCursor: null,
  } } }));
  await page.goto('/donor/dashboard');
  await page.getByRole('button', { name: /^Notifications,/ }).click();
  const list = page.locator('.fg-notification-list');
  await expect(page.getByText('Fixture notification 0', { exact: true })).toBeVisible();
  expect(await list.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(list).toHaveCSS('scrollbar-width', 'none');
  await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(page.getByText('Fixture notification 19', { exact: true })).toBeVisible();
});

test('dark volunteer and admin content has readable surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'VOLUNTEER');
  await page.goto('/volunteer/dashboard');
  const activity = page.locator('.volunteer-recent-list');
  await expect(activity.getByRole('link', { name: 'Fixture bananas', exact: true })).toHaveCSS('color', 'rgb(240, 244, 241)');
  await expect(activity.locator('li > div span')).toHaveCSS('color', 'rgb(166, 178, 170)');
  await expect(page.locator('.recharts-legend-item-text').first()).toHaveCSS('color', 'rgb(240, 244, 241)');
  await page.goto('/volunteer/tasks');
  await expect(page.locator('.volunteer-tasks-page .nearby-intro')).toHaveCSS('background-color', 'rgb(18, 20, 18)');
  await expect(page.getByRole('heading', { name: 'Find delivery tasks near you' })).toHaveCSS('color', 'rgb(240, 244, 241)');
  await page.unroute('**/api/**');
  await fixtureWorkspace(page, 'ADMIN');
  await page.goto('/admin/users/10000000-0000-4000-8000-000000000001');
  const cards = page.locator('.fg-account-activity-cards');
  await expect(cards.locator('> div').first()).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(cards.locator('span').first()).toHaveCSS('color', 'rgb(166, 178, 170)');
  await expect(page.locator('.fg-account-stats dd').first()).toHaveCSS('color', 'rgb(240, 244, 241)');
});

test('dark Google host requests the supported theme without a white app wrapper', async ({ page }) => {
  test.skip(process.env.VITE_GOOGLE_CLIENT_ID !== 'test-client', 'Run with the explicitly supplied fixture client ID.');
  await page.addInitScript(() => {
    localStorage.setItem('foodguard-theme', 'dark');
    (window as unknown as { google: unknown }).google = { accounts: { id: {
      initialize() {},
      renderButton(host: HTMLElement, options: { theme: string }) {
        host.dataset.testTheme = options.theme;
        const wrapper = document.createElement('div');
        wrapper.append(document.createElement('iframe'));
        host.append(wrapper);
      },
    } } };
  });
  await page.route('**/api/**', route => {
    if (new URL(route.request().url()).pathname.endsWith('/auth/google/start')) return route.fulfill({ json: { data: { flowId: '10000000-0000-4000-8000-000000000001', nonce: 'fixture-nonce', clientId: 'test-client' } } });
    return route.fulfill({ status: 204, body: '' });
  });
  await page.goto('/login');
  const host = page.locator('.gis-button');
  await expect(host).toHaveAttribute('data-test-theme', 'filled_black');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(host).toHaveCSS('color-scheme', 'light');
  await expect(host.locator('iframe')).toHaveCSS('color-scheme', 'light');
  await expect(host).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(host.locator('> div')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(host.locator('iframe')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('dark notification, request and profile surfaces stay readable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'DONOR');
  await page.goto('/donor/dashboard');
  const trigger = page.getByRole('button', { name: /^Notifications,/ });
  await trigger.hover();
  await expect(trigger).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await trigger.click();
  const close = page.getByRole('button', { name: 'Close notifications' });
  await close.hover();
  await expect(close).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(close).toHaveCSS('color', 'rgb(240, 244, 241)');
  await close.click();
  await page.goto('/account/profile');
  await expect(page.locator('.fg-profile-impact > div').first()).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(page.locator('.fg-profile-history small').first()).toHaveCSS('color', 'rgb(166, 178, 170)');
  await page.goto('/donor/requests?requirement=10000000-0000-4000-8000-000000000001');
  await expect(page.getByRole('heading', { name: 'Request details' })).toBeVisible();
  await expect(page.locator('.requirement-detail-fields dd').first()).toHaveCSS('color', 'rgb(240, 244, 241)');
  await expect(page.locator('.requirement-detail-summary-copy strong')).toHaveCSS('color', 'rgb(240, 244, 241)');
  await expect(page.locator('.nearby-radar > span').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('dark donor controls keep readable surfaces and one search focus ring', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'DONOR');
  await page.goto('/donor/dashboard');
  await expect(page.getByText('Fixture bananas').first()).toBeVisible({ timeout: 25000 });
  await expect(page.locator('.food-donation-card .food-display-expiry').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.fg-panel-icon').first()).toHaveCSS('background-color', 'rgb(37, 42, 37)');
  await expect(page.locator('.food-photo-placeholder ellipse').first()).toHaveCSS('fill', 'rgb(48, 59, 50)');
  const workspaceSearch = page.getByLabel('Find a workspace page');
  await workspaceSearch.focus();
  await expect(workspaceSearch).toHaveCSS('outline-style', 'none');
  await expect(page.locator('.fg-page-search')).toHaveCSS('outline-style', 'none');
  await expect(page.locator('.fg-page-search')).toHaveCSS('border-color', 'rgb(143, 212, 165)');
  await expect(page.getByRole('listbox', { name: 'Workspace pages' })).toHaveCSS('background-color', 'rgb(18, 20, 18)');
  await workspaceSearch.fill('history');
  await workspaceSearch.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'Donation history' })).toHaveAttribute('aria-selected', 'true');
  await workspaceSearch.press('Escape');
  await expect(page.getByRole('listbox', { name: 'Workspace pages' })).toBeHidden();
  await workspaceSearch.click();
  await page.getByRole('option', { name: 'Donation history' }).click();
  await expect(page).toHaveURL(/\/donor\/history$/);
  await page.goto('/donor/donations');
  const donationSearch = page.getByLabel('Search donations');
  await expect(donationSearch).toHaveCSS('background-color', 'rgb(30, 33, 30)');
  await expect(donationSearch).toHaveCSS('color', 'rgb(240, 244, 241)');
  await page.goto('/donor/create-donation');
  const address = page.getByLabel('Pickup address');
  await expect(address).toHaveCSS('background-color', 'rgb(30, 33, 30)');
  await expect(address).toHaveCSS('color', 'rgb(240, 244, 241)');
});

test('dark text fields use a focus border without an outline', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'dark'));
  await fixtureWorkspace(page, 'ADMIN');
  await page.goto('/admin/donations');
  const search = page.getByLabel('Search', { exact: true });
  await search.focus();
  await expect(search).toHaveCSS('outline-style', 'none');
  await expect(search).toHaveCSS('border-top-color', 'rgb(130, 219, 169)');
  await page.goto('/login?recovery=1');
  const email = page.getByLabel('Email address', { exact: true });
  await email.focus();
  await expect(email).toHaveCSS('outline-style', 'none');
  await expect(email).toHaveCSS('border-top-color', 'rgb(130, 219, 169)');
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`login renders in ${theme} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('foodguard-theme', value), theme);
      await page.route('**/api/**', route => route.fulfill({ status: 204, body: '' }));
      await page.route('https://accounts.google.com/**', route => route.abort());
      await page.goto('/login');
      await expect(page.getByLabel('Email address', { exact: true })).toBeVisible({ timeout: 25000 });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (theme === 'dark') {
        await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#20231f');
        expect(await page.locator('html').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(32, 35, 31)');
        const input = page.getByLabel('Email address', { exact: true });
        await expect(input).toHaveCSS('background-color', 'rgb(30, 33, 30)');
        await expect(input).toHaveCSS('color', 'rgb(240, 244, 241)');
        await expect(page.locator('.auth-divider > span').first()).toHaveCSS('background-color', 'rgb(48, 54, 48)');
      }
      await page.screenshot({ path: test.info().outputPath('login.png'), fullPage: true });
    });
  }
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 768, 1440]) {
    test(`public pages ${theme} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('foodguard-theme', value), theme);
      await page.route('**/api/**', route => route.fulfill({ status: 204, body: '' }));
      await page.route('https://accounts.google.com/**', route => route.abort());
      for (const path of ['/', '/register', '/forgot-password', '/admin/login', '/privacy', '/terms']) {
        await page.goto(path);
        await expect(page.locator('h1').first()).toBeVisible({ timeout: 25000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
        await page.screenshot({ path: test.info().outputPath(`${path.replaceAll('/', '') || 'landing'}.png`), fullPage: true });
      }
    });
  }
}

for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [390, 768, 1440]) {
      test(`${role} dashboard ${theme} ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(value => localStorage.setItem('foodguard-theme', value), theme);
        await fixtureWorkspace(page, role);
        await page.goto(`/${role.toLowerCase()}/dashboard`);
        await expect(page.locator('.fg-welcome')).toBeVisible({ timeout: 25000 });
        await expect(page.locator('.fg-welcome')).toContainText('Vikram');
        await expect(page.locator('.fg-stat').first()).toBeVisible();
        if (role === 'DONOR') await expect(page.getByText('Fixture bananas').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (theme === 'dark') {
          await expect(page.locator('.fg-topbar')).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
          if (width === 390) await expect(page.locator('.fg-bottom-nav')).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
          await expect(page.locator('.fg-stat').first()).toHaveCSS('background-color', 'rgb(18, 20, 18)');
          if (role === 'DONOR') await expect(page.locator('.food-donation-card').first()).toHaveCSS('background-color', 'rgb(18, 20, 18)');
          if (role === 'VOLUNTEER') await expect(page.locator('.volunteer-availability a')).toHaveCSS('color', 'rgb(143, 212, 165)');
          if (width === 1440) {
            const collapse = page.getByRole('button', { name: 'Collapse sidebar' });
            await collapse.hover();
            await expect(collapse).toHaveCSS('background-color', 'rgb(37, 42, 37)');
            await expect(collapse).toHaveCSS('color', 'rgb(240, 244, 241)');
            await collapse.click();
            await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-pressed', 'true');
            await page.getByRole('button', { name: 'Expand sidebar' }).click();
            await expect(page.locator('.fg-sidebar')).toHaveCSS('background-image', /linear-gradient\(172deg, rgb\(16, 28, 22\), rgb\(20, 39, 29\)\)/);
            await expect(page.locator('.fg-sidebar .fg-nav-item.is-active')).toHaveCSS('background-color', 'rgb(32, 59, 41)');
            await expect(page.locator('.fg-sidebar .fg-nav-item.is-active')).toHaveCSS('color', 'rgb(143, 212, 165)');
          }
        }
        await page.screenshot({ path: test.info().outputPath('dashboard.png'), fullPage: true });
        await page.goto('/account/profile');
        await expect(page.locator('.fg-settings-page')).toBeVisible({ timeout: 25000 });
        if (theme === 'dark' && width === 1440) await expect(page.locator('.fg-settings-menu')).toHaveCSS('border-right-color', 'rgb(48, 54, 48)');
        await page.screenshot({ path: test.info().outputPath('settings.png'), fullPage: true });
      });
    }
  }
}
