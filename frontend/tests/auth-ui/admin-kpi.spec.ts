import { expect, test } from '@playwright/test';
import { contrastIssues } from '../accessibility';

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
      if (parameter === 'role') {
        const selected = { DONOR: 'Donors', VOLUNTEER: 'Volunteers', ORPHANAGE: 'Orphanages' }[value]!;
        if (width < 768) await expect(page.getByRole('combobox', { name: 'User type' })).toContainText(selected);
        else await expect(page.getByRole('navigation', { name: 'Filter users by role' }).getByRole('button', { name: selected })).toHaveAttribute('aria-pressed', 'true');
      }
      if (parameter === 'status') {
        const selected = { AVAILABLE: 'Available', RESERVED: 'Reserved', ACTIVE: 'Active deliveries', DELIVERED: 'Delivered', CANCELLED_OR_REJECTED: 'Cancelled or rejected' }[value]!;
        await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toContainText(selected);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
});

test('populated user management stays within a tablet viewport in both themes', async ({ page }) => {
  const id = 'a0000000-0000-4000-8000-000000000001';
  const rowId = 'b0000000-0000-4000-8000-000000000001';
  const user = { id, role: 'ADMIN', approval: 'APPROVED', verified: true };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/refresh')) return route.fulfill({ json: { data: { accessToken: 'test', csrfToken: 'test', user } } });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test' } } });
    if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: { displayName: 'Synthetic admin', adultContact: '9000000000', address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false } } });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
    if (path.endsWith('/admin/users/summary')) return route.fulfill({ json: { data: { total: 1, active: 1, suspended: 0, newThisWeek: 1 } } });
    if (path.endsWith('/admin/users/last-logins')) return route.fulfill({ json: { data: [{ userId: rowId, lastLogin: null }] } });
    if (path.endsWith('/admin/users')) return route.fulfill({ json: { data: [{ id: rowId, email: 'synthetic@example.invalid', role: 'DONOR', approval: 'APPROVED', verified: true, createdAt: '2026-12-25T08:00:00Z', displayName: 'Synthetic donor', available: false }], nextCursor: null } });
    if (path.endsWith('/notifications')) return route.fulfill({ json: { data: { items: [], unread: 0 } } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.addInitScript(() => localStorage.setItem('foodguard-theme', 'system'));
  await page.goto('/admin/users');
  await expect(page.getByText('Synthetic donor').first()).toBeVisible();
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(colorScheme);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await contrastIssues(page), `${colorScheme} user management contrast at ${width}px`).toEqual([]);
    }
  }
});
