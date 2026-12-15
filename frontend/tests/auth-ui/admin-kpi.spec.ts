import { expect, test } from '@playwright/test';

test('admin KPI links open the matching server-side filters', async ({ page }) => {
  const user = { id: 'a0000000-0000-4000-8000-000000000001', role: 'ADMIN', approval: 'APPROVED', verified: true };
  const totals = { users: 1, donors: 1, volunteers: 1, orphanages: 1, donations: 1, availableDonations: 1, reservedDonations: 1, activeDeliveries: 1, completedDeliveries: 1, cancelledOrRejectedDeliveries: 1, openAlerts: 0, enabledDevices: 0 };
  let loggedIn = false;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test' } } });
    if (path.endsWith('/auth/refresh')) return loggedIn ? route.fulfill({ json: { data: { accessToken: 'test', csrfToken: 'test', user } } }) : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session' } });
    if (path.endsWith('/auth/login')) { loggedIn = true; return route.fulfill({ json: { data: { accessToken: 'test', csrfToken: 'test', user } } }); }
    if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Admin', adultContact: '1234567', address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false } } });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
    if (path.endsWith('/admin/overview')) return route.fulfill({ json: { data: { totals, distribution: [], months: [], recentDonations: [], recentDeliveries: [], recentUsers: [] } } });
    if (path.endsWith('/admin/users')) return route.fulfill({ json: { data: [], nextCursor: null } });
    if (path.endsWith('/admin/donations') || path.endsWith('/admin/deliveries')) return route.fulfill({ json: { data: [], total: 0, page: 1, pages: 0 } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill('admin@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const cases = [
    ['Registered users', '/admin/users', '', ''], ['Donors', '/admin/users', 'role', 'DONOR'], ['Volunteers', '/admin/users', 'role', 'VOLUNTEER'], ['Orphanages', '/admin/users', 'role', 'ORPHANAGE'],
    ['Food donations', '/admin/donations', '', ''], ['Available', '/admin/donations', 'status', 'AVAILABLE'], ['Reserved', '/admin/donations', 'status', 'RESERVED'],
    ['Active deliveries', '/admin/deliveries', 'status', 'ACTIVE'], ['Completed', '/admin/deliveries', 'status', 'DELIVERED'], ['Cancelled or rejected', '/admin/deliveries', 'status', 'CANCELLED_OR_REJECTED'],
  ];
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const [label, path, parameter, value] of cases) {
      await page.goto('/admin/dashboard');
      const request = page.waitForRequest(req => { const url = new URL(req.url()); return url.pathname.endsWith(path) && (!parameter || url.searchParams.get(parameter) === value); });
      await page.getByRole('link', { name: `View ${label}`, exact: true }).click();
      await request;
      await expect(page).toHaveURL(new RegExp(`${path}${parameter ? `\\?${parameter}=${value}` : '$'}`));
      if (parameter) await expect(page.getByRole('combobox', { name: parameter === 'role' ? 'Role' : 'Status', exact: true })).toHaveValue(value);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
});
