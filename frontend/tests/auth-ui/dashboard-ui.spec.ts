import { expect, test } from '@playwright/test';
import { contrastIssues } from '../accessibility';

const roles = ['DONOR', 'VOLUNTEER', 'ORPHANAGE', 'ADMIN'] as const;
for (const role of roles) {
  test(`UI-03 ${role} dashboard renders and reflows`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const user = {
      id: 'a0000000-0000-4000-8000-000000000001',
      role,
      approval: 'APPROVED',
      verified: true,
    };
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/deliveries/summary')) return route.fulfill({ json: { data: { active: 0, activeRequests: 0, completed: 0, categories: [], activity: [] } } });
      if (path.endsWith('/auth/csrf'))
        return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
      if (path.endsWith('/auth/refresh'))
        return route.fulfill({
          status: 401,
          json: { code: 'UNAUTHENTICATED', message: 'No session' },
        });
      if (path.endsWith('/auth/login'))
        return route.fulfill({
          json: {
            data: {
              accessToken: 'test-access',
              csrfToken: 'test-csrf',
              user,
            },
          },
        });
      if (path.endsWith('/me/profile'))
        return route.fulfill({
          json: {
            data: {
              displayName: 'Synthetic participant',
              adultContact: '9000000000',
              address: null,
              servicePoint: { lat: 15, lng: 30 },
              capacities: [],
              available: false,
            },
          },
        });
      if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
      if (path.endsWith('/donations/summary'))
        return route.fulfill({ json: { data: [] } });
      return route.fulfill({ json: { data: [], nextCursor: null } });
    });
    await page.goto('/login');
    await page
      .getByLabel('Email address', { exact: true })
      .fill('synthetic@example.invalid');
    await page
      .getByLabel('Password', { exact: true })
      .fill('Synthetic-passphrase-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Synthetic participant',
    );
    await expect(page.locator('.fg-stat, .fg-metric')).toHaveCount(
      role === 'ADMIN' ? 10 : 4,
    );
    if (role === 'DONOR') {
      await expect(
        page.getByRole('heading', { name: 'Donation overview' }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Food types donated' }),
      ).toBeVisible();
    }
    if (role === 'VOLUNTEER') {
      await expect(
        page.getByRole('heading', { name: 'Nearby food requests' }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Delivery tracking' }),
      ).toBeVisible();
    }
    if (role === 'ORPHANAGE') {
      await expect(
        page.getByRole('heading', { name: 'Food category insights' }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Received donations', exact: true }),
      ).toBeVisible();
    }
    await page.screenshot({
      path: `test-results/auth-ui/${role.toLowerCase()}-desktop.png`,
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(page.locator('.fg-shell')).toHaveClass(/is-collapsed/);
    for (const width of [320, 375, 390, 440, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await contrastIssues(page), `${role} text contrast at ${width}`).toEqual([]);
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        )
        .toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileNav = page.getByRole('navigation', { name: 'Mobile quick navigation' });
    await expect(mobileNav).toBeVisible();
    await expect(mobileNav.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('href', `/${role.toLowerCase()}/dashboard`);
    await mobileNav.getByRole('link', { name: 'Home', exact: true }).focus();
    await expect(mobileNav.getByRole('link', { name: 'Home', exact: true })).toBeFocused();
    await page.screenshot({
      path: `test-results/auth-ui/${role.toLowerCase()}-mobile.png`,
      fullPage: true,
    });
    expect(pageErrors).toEqual([]);
    if (role === 'DONOR') {
      await page.setViewportSize({ width: 1280, height: 844 });
      await page
        .getByRole('combobox', { name: 'Find a workspace page' })
        .fill('My donations');
      await page
        .getByRole('combobox', { name: 'Find a workspace page' })
        .press('Enter');
      await expect(page).toHaveURL('/donor/donations');
      await expect(
        page.getByRole('heading', { name: 'My donations' }),
      ).toBeVisible();
      await expect(page.getByText('No matching donations')).toBeVisible();
      expect(pageErrors).toEqual([]);
    }
    if (role === 'ORPHANAGE') {
      await page.setViewportSize({ width: 1280, height: 844 });
      await page.locator('a[href="/orphanage/nearby"]:visible').first().click();
      await page.getByRole('button', { name: 'Discover Nearby Food' }).click();
      await expect(
        page.getByRole('heading', { name: 'Available nearby' }),
      ).toBeVisible();
      await expect(page.getByText('No donations nearby')).toBeVisible();
      await page
        .locator('a[href="/orphanage/requests"]:visible')
        .first()
        .click();
      await expect(
        page.getByRole('heading', { name: 'Published requests' }),
      ).toBeVisible();
      await expect(page.getByText('No food requests')).toBeVisible();
      expect(pageErrors).toEqual([]);
    }
  });
}

test('unverified volunteer remains on account status and can refresh verification', async ({
  page,
}) => {
  let verified = false;
  let loggedIn = false;
  const user = () => ({
    id: 'a0000000-0000-4000-8000-000000000001',
    role: 'VOLUNTEER',
    approval: 'PENDING',
    verified,
  });
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf'))
      return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
    if (path.endsWith('/auth/refresh'))
      return loggedIn
        ? route.fulfill({
            json: {
              data: {
                accessToken: 'test-access',
                csrfToken: 'test-csrf',
                user: user(),
              },
            },
          })
        : route.fulfill({
            status: 401,
            json: { code: 'UNAUTHENTICATED', message: 'No session' },
          });
    if (path.endsWith('/auth/login')) {
      loggedIn = true;
      return route.fulfill({
        json: {
          data: {
            accessToken: 'test-access',
            csrfToken: 'test-csrf',
            user: user(),
          },
        },
      });
    }
    if (path.endsWith('/me/email-verification/send')) return route.fulfill({ status: 204 });
    if (path.endsWith('/me/email-verification/verify')) {
      if (route.request().postDataJSON()?.code !== '123456') return route.fulfill({ status: 400, json: { code: 'INVALID_CODE' } });
      verified = true;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/me/profile'))
      return route.fulfill({
        json: {
          data: {
            displayName: 'Synthetic volunteer',
            adultContact: '9000000000',
            address: null,
            servicePoint: { lat: 15, lng: 30 },
            capacities: [],
            available: false,
          },
        },
      });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user() } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill('pending@example.invalid');
  await page
    .getByLabel('Password', { exact: true })
    .fill('Synthetic-passphrase-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/account/status');
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await page.goto('/volunteer/dashboard');
  await expect(page).toHaveURL('/volunteer/dashboard');
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await page.getByLabel('Verification code digit 1 of 6').fill('123456');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).toHaveURL('/volunteer/dashboard');
});

test('verified pending donor enters the dashboard when the development API grants operational access', async ({
  page,
}) => {
  const user = {
    id: 'a0000000-0000-4000-8000-000000000001',
    role: 'DONOR',
    approval: 'PENDING',
    verified: true,
    operational: true,
  };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf'))
      return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
    if (path.endsWith('/auth/refresh'))
      return route.fulfill({
        status: 401,
        json: { code: 'UNAUTHENTICATED', message: 'No session' },
      });
    if (path.endsWith('/auth/login'))
      return route.fulfill({
        json: {
          data: {
            accessToken: 'test-access',
            csrfToken: 'test-csrf',
            user,
          },
        },
      });
    if (path.endsWith('/me/profile'))
      return route.fulfill({
        json: {
          data: {
            displayName: 'Synthetic donor',
            adultContact: '9000000000',
            address: null,
            servicePoint: { lat: 15, lng: 30 },
            capacities: [],
            available: false,
          },
        },
      });
    if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
    if (path.endsWith('/donations/summary'))
      return route.fulfill({ json: { data: [] } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
  await page.goto('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill('synthetic@example.invalid');
  await page
    .getByLabel('Password', { exact: true })
    .fill('Synthetic-passphrase-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/donor/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Donation overview' }),
  ).toBeVisible();
});

for (const role of ['DONOR', 'VOLUNTEER', 'ORPHANAGE'] as const) {
  test(`${role} dashboard renders an actual chart from API records`, async ({
    page,
  }) => {
    const user = {
      id: 'a0000000-0000-4000-8000-000000000001',
      role,
      approval: 'APPROVED',
      verified: true,
    };
    const donation = {
      id: 'b0000000-0000-4000-8000-000000000001',
      category: 'COOKED',
      description: 'Synthetic meal lot',
      quantity: '12',
      unit: 'SERVING',
      allergens: [],
      storageHistory: 'Synthetic fixture',
      preparedAt: '2026-12-14T08:00:00Z',
      useBy: '2026-12-15T08:00:00Z',
      status: 'AVAILABLE',
      version: 1,
      photoId: null,
    };
    const delivered = {
      id: 'c0000000-0000-4000-8000-000000000001',
      category: 'COOKED',
      quantity: '12',
      unit: 'SERVING',
      status: 'DELIVERED',
      version: 1,
      useBy: '2026-12-15T08:00:00Z',
      distanceM: null,
      createdAt: '2026-12-14T08:00:00Z',
    };
    await page.route('**/api/**', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.endsWith('/deliveries/summary')) return route.fulfill({ json: { data: { active: 0, activeRequests: 0, completed: 1, categories: [{ category: 'COOKED', count: 1 }], activity: [{ name: '2026-12', pickups: 1, deliveries: 1 }] } } });
      if (path.endsWith('/auth/csrf'))
        return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
      if (path.endsWith('/auth/refresh'))
        return route.fulfill({
          status: 401,
          json: { code: 'UNAUTHENTICATED', message: 'No session' },
        });
      if (path.endsWith('/auth/login'))
        return route.fulfill({
          json: {
            data: {
              accessToken: 'test-access',
              csrfToken: 'test-csrf',
              user,
            },
          },
        });
      if (path.endsWith('/me/profile'))
        return route.fulfill({
          json: {
            data: {
              displayName: 'Synthetic participant',
              adultContact: '9000000000',
              address: null,
              servicePoint: { lat: 15, lng: 30 },
              capacities: [],
              available: false,
            },
          },
        });
      if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
      if (path.endsWith('/donations/summary'))
        return route.fulfill({
          json: {
            data: [
              {
                unit: 'SERVING',
                status: 'AVAILABLE',
                lots: 1,
                quantity: '12',
              },
            ],
          },
        });
      if (path.endsWith('/donations'))
        return route.fulfill({
          json: { data: [donation], nextCursor: null },
        });
      if (
        path.endsWith('/deliveries') &&
        url.searchParams.get('view') === 'history'
      )
        return route.fulfill({
          json: { data: [delivered], nextCursor: null },
        });
      return route.fulfill({ json: { data: [], nextCursor: null } });
    });
    await page.goto('/login');
    await page
      .getByLabel('Email address', { exact: true })
      .fill('synthetic@example.invalid');
    await page
      .getByLabel('Password', { exact: true })
      .fill('Synthetic-passphrase-2026');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    if (role === 'ORPHANAGE') await expect(page.getByRole('progressbar', { name: /Cooked meals: 1/ })).toBeVisible();
    else await expect(page.locator('.fg-chart svg').first()).toBeVisible();
  });
}

test('Donor dashboard redesign: responsive desktop/tablet/mobile layouts, real data, priority order and Settings logout', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  let loggedOut = false;
  const user = {
    id: 'a0000000-0000-4000-8000-000000000001',
    role: 'DONOR',
    approval: 'APPROVED',
    verified: true,
  };
  const donations = [
    {
      id: 'b0000000-0000-4000-8000-000000000001',
      category: 'COOKED',
      description: 'Veg Biryani',
      quantity: '20',
      unit: 'SERVING',
      allergens: ['UNKNOWN'],
      storageHistory: 'Kept hot in insulated steel containers',
      preparedAt: '2026-12-14T11:30:00Z',
      useBy: '2026-12-15T18:00:00Z',
      createdAt: '2026-12-14T12:50:00Z',
      status: 'AVAILABLE',
      version: 1,
      photoId: null,
      pickupAddress: 'ANITS, Visakhapatnam',
    },
    {
      id: 'b0000000-0000-4000-8000-000000000002',
      category: 'BAKERY',
      description: 'Chapati & Curry',
      quantity: '30',
      unit: 'SERVING',
      allergens: ['GLUTEN'],
      storageHistory: 'Packed in food-grade boxes',
      preparedAt: '2026-12-12T03:00:00Z',
      useBy: '2026-12-13T09:00:00Z',
      createdAt: '2026-12-12T03:40:00Z',
      status: 'RESERVED',
      version: 2,
      photoId: null,
      pickupAddress: 'Urban Shelter Home, Visakhapatnam',
    },
  ];
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'maps.googleapis.com') return route.abort();
    const path = url.pathname;
    if (path.endsWith('/auth/csrf'))
      return route.fulfill({ json: { data: { csrfToken: 'test-csrf' } } });
    if (path.endsWith('/auth/refresh'))
      return route.fulfill({
        status: 401,
        json: { code: 'UNAUTHENTICATED', message: 'No session' },
      });
    if (path.endsWith('/auth/login')) {
      loggedOut = false;
      return route.fulfill({
        json: {
          data: {
            accessToken: 'test-access',
            csrfToken: 'test-csrf',
            user,
          },
        },
      });
    }
    if (path.endsWith('/auth/logout')) {
      loggedOut = true;
      return route.fulfill({ status: 204, body: '' });
    }
    if (path.endsWith('/me/profile'))
      return route.fulfill({
        json: {
          data: {
            displayName: 'Bhanu Prakash',
            adultContact: '+919000000000',
            address: 'Visakhapatnam',
            servicePoint: { lat: 17.6868, lng: 83.2185 },
            capacities: [],
            available: false,
          },
        },
      });
    if (path.endsWith('/me'))
      return route.fulfill(
        loggedOut
          ? {
              status: 401,
              json: { code: 'UNAUTHENTICATED', message: 'Signed out' },
            }
          : { json: { data: user } },
      );
    if (path.endsWith('/donations/summary'))
      return route.fulfill({
        json: {
          data: [
            { unit: 'SERVING', status: 'AVAILABLE', lots: 1, quantity: '20' },
            { unit: 'SERVING', status: 'RESERVED', lots: 1, quantity: '30' },
            {
              unit: 'SERVING',
              status: 'DISTRIBUTED',
              lots: 1,
              quantity: '15',
            },
          ],
        },
      });
    if (path.endsWith('/donations/' + donations[0].id))
      return route.fulfill({ json: { data: donations[0] } });
    if (path.endsWith('/donations/' + donations[1].id))
      return route.fulfill({ json: { data: donations[1] } });
    if (path.endsWith('/donations'))
      return route.fulfill({ json: { data: donations, nextCursor: null } });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill('donor@example.invalid');
  await page
    .getByLabel('Password', { exact: true })
    .fill('Synthetic-passphrase-2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/donor/dashboard');

  // Header & Sidebar requirements
  const sidebar = page.locator('.fg-sidebar');
  await expect(sidebar.getByRole('link', { name: 'Settings' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Profile' })).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: 'Sign out' })).toHaveCount(
    0,
  );

  const header = page.locator('.fg-topbar');
  await expect(header.getByRole('link', { name: 'Account settings for Bhanu' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0);
  await expect(header.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await expect(header.locator('.fg-profile-menu')).toHaveCount(0);

  // Banner, KPIs, Chart, Impact & Recent Donations table on Desktop
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Bhanu Prakash',
  );
  await expect(
    page.getByRole('link', { name: 'Donate Food' }).first(),
  ).toBeVisible();
  await expect(page.locator('.food-recent-grid')).toBeVisible();
  await expect(page.locator('.food-recent-grid')).toContainText('Veg Biryani');
  await expect(page.locator('.food-recent-grid')).toContainText(
    'ANITS, Visakhapatnam',
  );
  await expect(page.locator('.food-recent-grid')).toContainText('20 servings');
  await expect(page.locator('.food-recent-grid .food-donation-card')).toHaveCount(2);
  await page.screenshot({
    path: 'test-results/auth-ui/donor-redesign-desktop-1440.png',
    fullPage: true,
  });

  // Tablet view (1024x768)
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: 'test-results/auth-ui/donor-redesign-tablet-1024.png',
    fullPage: true,
  });

  // Mobile view (390x844) & 320px reflow
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
  }
  await expect(page.locator('.food-recent-grid')).toBeVisible();
  await expect(page.locator('.fg-donation-table-wrap')).toBeHidden();
  const bottomNav = page.getByRole('navigation', {
    name: 'Mobile quick navigation',
  });
  await expect(bottomNav).toBeVisible();
  for (const label of ['Home', 'Requests', 'Donate', 'Track', 'Profile']) {
    await expect(bottomNav.getByRole('link', { name: label })).toBeVisible();
  }
  // Verify Recent Donations appears above Donation Overview on mobile
  const recentTop = await page
    .locator('.fg-donor-recent')
    .evaluate((el) => el.getBoundingClientRect().top);
  const analyticsTop = await page
    .locator('.fg-donor-analytics')
    .evaluate((el) => el.getBoundingClientRect().top);
  expect(recentTop).toBeLessThan(analyticsTop);

  await page.screenshot({
    path: 'test-results/auth-ui/donor-redesign-mobile-390.png',
    fullPage: true,
  });

  // Bottom navigation to Donate & Settings -> Sign out
  await bottomNav.getByRole('link', { name: 'Donate' }).click();
  await expect(page).toHaveURL('/donor/create-donation');
  await bottomNav.getByRole('link', { name: 'Profile' }).click();
  await expect(page).toHaveURL('/account/profile');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Account settings' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
  expect(pageErrors).toEqual([]);
});
