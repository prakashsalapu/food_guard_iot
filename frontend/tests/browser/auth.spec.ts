import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  fixtureMapTiles,
  selectRegistrationPoint,
  fillRegistrationAccount,
} from '../registration';

test.skip(
  process.env.FG_BROWSER_TEST !== 'yes',
  'Use the isolated backend verification runner.',
);
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<
  string,
  string
>;
const password = process.env.FG_TEST_PASSWORD || '';
async function signIn(page: Page, role: string) {
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill(accounts[role]!);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
}

test('Startup reliability: fresh mobile access, inline loader and anonymous redirect', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.clock.install();
  await page.route('**/src/main.tsx', async route => { await gate; await route.continue(); });
  try {
    await page.goto('/donor/dashboard', { waitUntil: 'commit' });
    await expect(page.getByRole('status')).toHaveText('Connecting to FoodGuard...');
    expect(await page.locator('.fg-startup-card').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(250, 248, 239)');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.clock.fastForward(30000);
    await expect(page.getByRole('alert')).toHaveText('Unable to connect. Please try again.');
  } finally { release(); }
  await expect(page).toHaveURL('/login');
  await expect(page.getByLabel('Email address', { exact: true })).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(/â€¦|Ã|�/);
});

test('Startup reliability: independent simultaneous accounts and same-account devices', async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  try {
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all(pages.map((page, index) => signIn(page, index === 1 ? 'ORPHANAGE' : 'DONOR')));
    await Promise.all(pages.map(page => page.reload()));
    for (const page of pages) await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
    await pages[0]!.goto('/account/profile');
    await pages[0]!.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(pages[0]!).toHaveURL('/login');
    for (const page of pages.slice(1)) {
      await page.reload();
      await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
    }
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('Startup reliability: slow bootstrap, bounded outage recovery and single refresh', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await signIn(page, 'DONOR');
  let calls = 0;
  let rotations = 0;
  page.on('request', request => { if (request.url().endsWith('/auth/refresh')) rotations += 1; });
  await page.route('**/auth/csrf', async route => {
    calls += 1;
    if (calls <= 2) await route.fulfill({ status: 503, json: { code: 'TEMPORARILY_UNAVAILABLE', message: 'Temporary failure.' } });
    else {
      await new Promise(resolve => setTimeout(resolve, 300));
      await route.continue();
    }
  });
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Reconnecting');
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
  expect(calls).toBe(3);
  expect(rotations).toBe(1);
  await page.unroute('**/auth/csrf');
  calls = 0;
  await page.route('**/auth/csrf', async route => { calls += 1; await route.abort('timedout'); });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
  expect(calls).toBe(3);
  await page.unroute('**/auth/csrf');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Startup reliability: logout network failure preserves session until successful retry', async ({ page }) => {
  await signIn(page, 'DONOR');
  await page.goto('/account/profile');
  await page.route('**/auth/logout', route => route.abort('failed'));
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Service is unavailable');
  await expect(page).toHaveURL('/account/profile');
  await page.unroute('**/auth/logout');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('/login');
});

test('Startup reliability: refresh limits preserve other browsers login budget', async ({ page, browser }) => {
  test.setTimeout(90000);
  await signIn(page, 'DONOR');
  const statuses = await page.evaluate(async () => navigator.locks.request('foodguard-auth-cookie', async () => {
    const root = 'http://localhost:5084/api/v1/auth';
    const results: number[] = [];
    for (let attempt = 0; attempt < 21; attempt += 1) {
      const bootstrap = await fetch(`${root}/csrf`, { credentials: 'include' });
      const csrf = await bootstrap.json();
      const response = await fetch(`${root}/refresh`, { method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.data.csrfToken }, body: '{}' });
      results.push(response.status);
    }
    return results;
  }));
  expect(statuses.slice(0, 20)).toEqual(Array(20).fill(200));
  expect(statuses[20]).toBe(429);
  const other = await browser.newContext();
  try { await signIn(await other.newPage(), 'ORPHANAGE'); }
  finally { await other.close(); }
});

for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER']) {
  test(`${role} registration, pending status and reload restoration`, async ({
    page,
  }) => {
    const email = `${randomUUID()}@example.invalid`;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fixtureMapTiles(page);
    await page.goto(`/register/${role.toLowerCase()}`);
    await fillRegistrationAccount(page, email, password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByText('Enter a display name.')).toBeVisible();
    await page
      .getByLabel('Display name', { exact: true })
      .fill(`Synthetic ${role}`);
    await page
      .getByLabel('Adult contact', { exact: true })
      .fill('Synthetic adult');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await selectRegistrationPoint(page);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(
      page.getByRole('heading', { name: 'Registration received' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Go to sign in' }).click();
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL('/account/status');
    await expect(
      page.getByRole('heading', { name: 'Email verification pending' }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Email verification pending' }),
    ).toBeVisible();
    await page.goto(`/${role.toLowerCase()}/dashboard`);
    await expect(page).toHaveURL('/account/status');
    expect(
      await page.evaluate(() => [localStorage.length, sessionStorage.length]),
    ).toEqual([0, 0]);
  });
}
for (const role of ['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER']) {
  test(`${role} login, correct dashboard, cross-role denial and logout`, async ({
    page,
  }) => {
    await signIn(page, role);
    await expect(
      page.getByRole('heading', { name: /dashboard$/i }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('heading', { name: /dashboard$/i }),
    ).toBeVisible();
    await page.goto(role === 'ADMIN' ? '/donor/dashboard' : '/admin/dashboard');
    await expect(page).toHaveURL('/unauthorized');
    await page.getByRole('link', { name: 'Return to your account' }).click();
    await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL('/login');
    await page.goto(`/${role.toLowerCase()}/dashboard`);
    await expect(page).toHaveURL('/login');
  });
}
test('invalid login, protected URLs, no public admin and mobile reflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/admin/dashboard');
  await expect(page).toHaveURL('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill(`missing.${randomUUID()}@example.invalid`);
  await page
    .getByLabel('Password', { exact: true })
    .fill('invalid-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Invalid credentials or session.',
  );
  await page.goto('/register/admin');
  await expect(page).toHaveURL('/register');
  await expect(page.getByRole('link', { name: /Administrator/ })).toHaveCount(
    0,
  );
  for (const path of ['/', '/login', '/register', '/register/volunteer']) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});
test('profile update, password change and invalidation of old password', async ({
  page,
}) => {
  await signIn(page, 'VOLUNTEER');
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  await expect(
    page.getByRole('heading', { name: 'Your profile' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Edit profile', exact: true }).click();
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Updated synthetic volunteer');
  await page.getByLabel('Available to volunteer').check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(
    page.getByText('Updated synthetic volunteer', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Change password', exact: true })
    .click();
  await page
    .getByLabel('Current password', { exact: true })
    .fill('incorrect-current');
  await page.getByLabel('New password', { exact: true }).fill(`${password}new`);
  await page
    .getByRole('button', { name: 'Change password and sign out' })
    .click();
  await expect(page.getByRole('alert')).toContainText('Invalid credentials');
  await page.getByLabel('Current password', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: 'Change password and sign out' })
    .click();
  await expect(page).toHaveURL('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill(accounts.VOLUNTEER!);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid credentials');
  await page.getByLabel('Password', { exact: true }).fill(`${password}new`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/volunteer/dashboard');
});
test('actual cookie CSRF and concurrent old-session 401 recovery across profile requests', async ({
  page,
}) => {
  await signIn(page, 'DONOR');
  let rotations = 0;
  let csrfRequests = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/auth/refresh')) rotations += 1;
    if (request.url().endsWith('/auth/csrf')) csrfRequests += 1;
  });
  // Rotate the actual cookie out-of-band to invalidate the in-memory access session.
  // Never inspect or print the cookie or access token.
  expect(
    await page.evaluate(async () => {
      const root = 'http://localhost:5084/api/v1';
      const csrf = await fetch(`${root}/auth/csrf`, {
        credentials: 'include',
      }).then((result) => result.json());
      const denied = await fetch(`${root}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const refreshed = await fetch(`${root}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf.data.csrfToken,
        },
        body: '{}',
      });
      return [denied.status, refreshed.status];
    }),
  ).toEqual([403, 200]);
  const before = rotations;
  await page.getByRole('link', { name: 'Profile', exact: true }).first().click();
  await expect(
    page.getByRole('heading', { name: 'My profile' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Active sessions' }),
  ).toBeVisible();
  await expect.poll(() => rotations - before).toBe(1);
  expect(csrfRequests).toBeGreaterThan(0);
  expect(
    await page.evaluate(() => document.cookie.includes('fg_refresh')),
  ).toBe(false);
  // Expired/missing cookies must lead back to login without restoration loops.
  await page.context().clearCookies({ name: 'fg_refresh' });
  await page.reload();
  await expect(page).toHaveURL('/login');
});
test('multiple tabs serialize cookie rotation and propagate logout', async ({
  page,
  context,
}) => {
  await signIn(page, 'ORPHANAGE');
  const other = await context.newPage();
  await other.goto('/orphanage/dashboard');
  await expect(
    other.getByRole('navigation', { name: 'Workspace navigation' }),
  ).toBeVisible();
  await Promise.all([page.reload(), other.reload()]);
  await expect(
    page.getByRole('navigation', { name: 'Workspace navigation' }),
  ).toBeVisible();
  await expect(
    other.getByRole('navigation', { name: 'Workspace navigation' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Profile', exact: true }).first().click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await expect(other).toHaveURL('/login');
});
test('email verification and suspension states follow the actual backend', async ({
  page,
}) => {
  await page.goto('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill(accounts.PENDING!);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Email verification pending' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill(accounts.SUSPENDED!);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Invalid credentials or session.',
  );
  await expect(page).toHaveURL('/login');
});
test('orphanage profile capacity preserves separate units', async ({
  page,
}) => {
  await signIn(page, 'ORPHANAGE');
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  await page.getByRole('link', { name: 'Edit profile', exact: true }).click();
  await page.getByLabel('Maximum servings', { exact: true }).fill('12');
  await page.getByLabel('Maximum kilograms', { exact: true }).fill('4.5');
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(
    page.getByText('12 serving (0 reserved)', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('4.5 kg (0 reserved)', { exact: true }),
  ).toBeVisible();
});

test('workspace navigation mobile drawer and unavailable monitoring', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await signIn(page, 'VOLUNTEER');
  await expect(page.getByText('Reading unavailable').first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('link', { name: 'Device monitoring' })
    .click();
  await expect(
    page
      .getByRole('heading', { name: 'Device monitoring', exact: true })
      .first(),
  ).toBeVisible();
  await expect(page.getByText('Reading unavailable').first()).toBeVisible();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('admin user list uses the authorized account endpoint', async ({
  page,
}) => {
  await signIn(page, 'ADMIN');
  await page
    .getByRole('navigation', { name: 'Workspace navigation' })
    .getByRole('link', { name: 'User management' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'User management', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(
    page.getByRole('columnheader', { name: 'Email verified' }),
  ).toBeVisible();
});

test('phase5 responsive keyboard navigation and browser errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      !message.text().includes('Failed to load resource')
    )
      errors.push(message.text());
  });
  await signIn(page, 'VOLUNTEER');
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(
      page.getByRole('heading', { name: 'Volunteer dashboard' }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width < 768) {
      const trigger = page.getByRole('button', { name: 'Open navigation' });
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).not.toBeVisible();
      await expect(trigger).toBeFocused();
    } else {
      const collapse = page.getByRole('button', { name: 'Collapse sidebar' });
      await collapse.click();
      await expect(
        page.getByRole('button', { name: 'Expand sidebar' }),
      ).toBeVisible();
      await expect(
        page
          .getByRole('navigation', { name: 'Workspace navigation' })
          .getByRole('link', { name: 'Device monitoring' }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Expand sidebar' }).click();
    }
    await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
    await expect(
      page.getByRole('heading', { name: 'Your profile' }),
    ).toBeVisible();
  }
  await page.goto('/account/profile/edit');
  await expect(page.getByLabel('Display name', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Adult contact', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('phase5 unavailable and failure states', async ({ page }) => {
  await signIn(page, 'ADMIN');
  await page.route('**/api/v1/admin/users**', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'TEMPORARILY_UNAVAILABLE',
        message: 'Service temporarily unavailable.',
      }),
    }),
  );
  await page
    .getByRole('navigation', { name: 'Workspace navigation' })
    .getByRole('link', { name: 'User management' })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    'Service temporarily unavailable.',
  );
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Workspace navigation' })
    .getByRole('link', { name: 'Risk alerts' })
    .click();
  await expect(
    page.getByText('Risk alerts is not available yet'),
  ).toBeVisible();
});

test('phase5 settings keyboard logout', async ({ page }) => {
  await signIn(page, 'DONOR');
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/donor/dashboard');
  await expect(page).toHaveURL('/login');
});
