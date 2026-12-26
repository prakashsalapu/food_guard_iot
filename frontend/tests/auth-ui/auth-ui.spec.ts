import { chromium, expect, test, type Page } from '@playwright/test';
import {
  fixtureMapTiles,
  selectRegistrationPoint,
  fillRegistrationAccount,
} from '../registration';

const password = 'Synthetic-passphrase-2026';
const fixtureUser = {
  id: 'a0000000-0000-4000-8000-000000000001',
  role: 'DONOR',
  approval: 'APPROVED',
  verified: true,
};

// Transport fixtures only. No real accounts, database writes or OAuth simulation in application code.
async function anonymousApi(page: Page) {
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/csrf'))
      return route.fulfill({ json: { data: { csrfToken: 'ui-test-csrf' } } });
    if (path.endsWith('/auth/refresh'))
      return route.fulfill({
        status: 401,
        json: { code: 'UNAUTHENTICATED', message: 'No session.' },
      });
    if (path.endsWith('/health'))
      return route.fulfill({ json: { data: { status: 'ok' } } });
    if (path.endsWith('/me'))
      return route.fulfill({ json: { data: fixtureUser } });
    if (path.endsWith('/me/profile'))
      return route.fulfill({
        json: {
          data: {
            displayName: 'Synthetic adult',
            adultContact: '9000000000',
            address: null,
            servicePoint: { lat: 15, lng: 30 },
            capacities: [],
            available: false,
          },
        },
      });
    return route.fulfill({ json: { data: [], nextCursor: null } });
  });
}
test.beforeEach(async ({ page }) => {
  await anonymousApi(page);
  await fixtureMapTiles(page);
});

test.describe('responsive authentication branding', () => {
  for (const viewport of [
    { width: 320, height: 740 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    test(`keeps branding stable across pages at ${viewport.width}px`, async () => {
      const browser = await chromium.launch({ channel: 'chrome' });
      const context = await browser.newContext({ viewport, baseURL: 'http://localhost:5187', reducedMotion: 'reduce' });
      const page = await context.newPage();
      try {
        await anonymousApi(page);
        await page.goto('/login');
        const logo = page.locator('.auth-brand-icon');
        const branding = page.locator('.auth-story-copy');
        const initialLogo = await logo.boundingBox();
        const initialBranding = await branding.boundingBox();
        expect(initialLogo).not.toBeNull();
        expect(initialBranding).not.toBeNull();

        for (const [link, path] of [
          [/Create an account/i, '/register'],
          [/^Sign in/i, '/login'],
          [/Forgot password/i, '/forgot-password'],
        ] as const) {
          await page.getByRole('link', { name: link }).click();
          await expect(page).toHaveURL(path);
          await expect(page.locator('.auth-form-content h1')).toBeVisible();
          await expect(logo).toBeVisible();
          await expect.poll(async () => {
            const nextLogo = await logo.boundingBox();
            const nextBranding = await branding.boundingBox();
            return !!nextLogo && !!nextBranding &&
              Math.abs(nextLogo.y - initialLogo!.y) <= 1 &&
              Math.abs(nextLogo.height - initialLogo!.height) <= 1 &&
              Math.abs(nextBranding.height - initialBranding!.height) <= 1;
          }).toBe(true);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          if (path === '/forgot-password') {
            await expect(page.locator('.auth-form-content h1')).toHaveCSS('font-size', viewport.width <= 680 ? '23px' : '24px');
          }
        }
      } finally {
        await context.close();
        await browser.close();
      }
    });
  }
});

test('UI-02C browser geolocation requires a click and explicit confirmation', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'], { origin: 'http://localhost:5187' });
  await context.setGeolocation({ latitude: 12.345678, longitude: 77.123456, accuracy: 4 });
  await page.goto('/register/donor');
  await fillRegistrationAccount(page, 'location@example.invalid', password);
  await page.getByLabel('Display name').fill('Synthetic donor');
  await page.getByLabel('Indian mobile number').fill('9876543210');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use my current location' })).toBeVisible();
  await page.getByRole('button', { name: 'Use my current location' }).click();
  await expect(page.getByRole('button', { name: /^Confirm (pickup|location)$/ })).toBeVisible();
  await page.getByRole('button', { name: /^Confirm (pickup|location)$/ }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review your details' })).toBeVisible();
  await page.route('**/api/v1/auth/register', route => {
    expect(route.request().postDataJSON().servicePoint).toEqual({ lat: 12.345678, lng: 77.123456 });
    return route.fulfill({ status: 201, json: { data: { accessToken: 'ui-test-access', csrfToken: 'ui-test-csrf', user: fixtureUser } } });
  });
  await page.getByRole('checkbox', { name: /I agree to FoodGuard/ }).check();
    await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/donor/dashboard');
});

test('UI-02C profile editing submits a newly confirmed map point', async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  await page.route('**/api/v1/auth/login', route => route.fulfill({ json: { data: {
    accessToken: 'ui-test-access', csrfToken: 'ui-test-csrf', user: fixtureUser,
  } } }));
  await page.route('**/api/v1/me/profile', route => {
    const profile = {
      displayName: 'Synthetic adult', adultContact: '9000000000',
      address: null, servicePoint: { lat: 15, lng: 30 }, capacities: [], available: false,
    };
    if (route.request().method() === 'PATCH') submitted = route.request().postDataJSON();
    return route.fulfill({ json: { data: profile } });
  });
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill('synthetic@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  await page.getByRole('link', { name: 'Edit profile' }).click();
  await expect(page.getByRole('heading', { name: 'Edit profile' })).toBeVisible();
  await expect(page.getByLabel(/latitude|longitude/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  const map = page.getByRole('region', { name: 'Service location map' });
  await expect(map).toBeVisible();
  await map.focus();
  await map.press('ArrowRight');
  await page.getByRole('button', { name: 'Use map center' }).click();
  await page.getByRole('button', { name: /^Confirm (pickup|location)$/ }).click();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect.poll(() => submitted).toBeTruthy();
  expect(submitted?.servicePoint).toEqual({ lat: expect.any(Number), lng: expect.any(Number) });
  expect(submitted?.servicePoint).not.toEqual({ lat: 15, lng: 30 });
});

for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN']) {
  test(`UI-02A ${role} login uses existing services and dashboard redirection`, async ({
    page,
  }) => {
    await page.route('**/api/v1/auth/login', async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        email: 'synthetic@example.invalid',
        password,
      });
      await route.fulfill({
        json: {
          data: {
            accessToken: 'ui-test-access',
            csrfToken: 'ui-test-csrf',
            user: { ...fixtureUser, role },
          },
        },
      });
    });
    await page.route('**/api/v1/me', (route) =>
      route.fulfill({ json: { data: { ...fixtureUser, role } } }),
    );
    await page.goto('/login');
    await expect(
      page.getByRole('heading', { name: 'Welcome back' }),
    ).toBeVisible();
    await expect(page.getByText('Google sign-in is unavailable.')).toBeVisible();
    await page
      .getByLabel('Email address', { exact: true })
      .fill('synthetic@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page
      .getByRole('button', { name: 'Show password', exact: true })
      .click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
      'type',
      'text',
    );
    await page
      .getByRole('button', { name: 'Hide password', exact: true })
      .click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    expect(await page.evaluate(() => {
      const allowedLocal = new Set(['foodguard-dev-lifecycle', 'foodguard-permission-onboarding-a0000000-0000-4000-8000-000000000001']);
      const unexpected = [...Object.keys(localStorage).filter(key => !allowedLocal.has(key)), ...Object.keys(sessionStorage).filter(key => key !== 'foodguard-dev-tab')];
      const credentialKeys = [localStorage, sessionStorage].flatMap(store => Object.keys(store).filter(key => /ui-test-access|ui-test-csrf|Synthetic-passphrase-2026/.test(store.getItem(key) ?? '')));
      return { unexpected, credentialKeys };
    })).toEqual({ unexpected: [], credentialKeys: [] });
  });
}

for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER']) {
  test(`UI-02A ${role} role selection and complete stepped registration`, async ({
    page,
  }) => {
    const roleUser = { ...fixtureUser, role, verified: false, operational: true };
    await page.route('**/api/v1/me', route => route.fulfill({ json: { data: roleUser } }));
    if (role === 'VOLUNTEER')
      await page.setViewportSize({ width: 390, height: 844 });
    let submitted: Record<string, unknown> | undefined;
    await page.route('**/api/v1/auth/register', (route) => {
      submitted = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { data: {
        accessToken: 'ui-test-access', csrfToken: 'ui-test-csrf', user: roleUser,
      } } });
    });
    await page.goto('/register');
    await expect(
      page.getByRole('button', { name: 'Continue', exact: true }),
    ).toBeDisabled();
    const radio = page.getByRole('radio', {
      name: new RegExp(`^${role}`, 'i'),
    });
    await radio.check();
    await expect(radio).toBeChecked();
    if (role === 'DONOR')
      await page.screenshot({
        path: 'test-results/auth-ui/role-selection-desktop.png',
        fullPage: true,
      });
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page).toHaveURL(`/register/${role.toLowerCase()}`);
    await expect(
      page.getByText(
        `${role.charAt(0)}${role.slice(1).toLowerCase()} account`,
        { exact: true },
      ),
    ).toBeVisible();
    await page
      .getByLabel('Email address', { exact: true })
      .fill('synthetic@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page
      .getByLabel('Confirm password', { exact: true })
      .fill('Different-passphrase');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(
      page.getByText('Passwords do not match.', { exact: true }),
    ).toBeVisible();
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page
      .getByLabel('Display name', { exact: true })
      .fill('Synthetic organization');
    await page
      .getByLabel('Indian mobile number', { exact: true })
      .fill('9876543210');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByLabel('Latitude', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Longitude', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Use my current location' }),
    ).toBeEnabled();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(
      page.getByText('Choose a service location on the map before continuing.'),
    ).toBeVisible();
    expect(submitted).toBeUndefined();
    await selectRegistrationPoint(page);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Review your details' }),
    ).toBeVisible();
    if (role === 'VOLUNTEER') {
      const skip = page.getByRole('link', {
        name: 'Skip to form',
        exact: true,
      });
      await expect(skip).not.toBeFocused();
      expect(
        await skip.evaluate((element) => getComputedStyle(element).clipPath),
      ).toBe('inset(50%)');
      await skip.focus();
      await expect(skip).toBeFocused();
      await skip.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
    }
    if (role === 'VOLUNTEER')
      await page.screenshot({
        path: 'test-results/auth-ui/registration-review-mobile.png',
        fullPage: true,
      });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page.getByText('Location confirmed', { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('checkbox', { name: /I agree to FoodGuard/ }).check();
    await page
      .getByRole('button', { name: 'Create account', exact: true })
      .click();
    await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`);
    expect(Object.keys(submitted!).sort()).toEqual([
      'adultContact',
      'displayName',
      'email',
      'password',
      'policyAccepted',
      'role',
      'servicePoint',
    ]);
    expect(submitted?.role).toBe(role);
    expect(submitted?.servicePoint).toEqual({
      lat: expect.any(Number),
      lng: expect.any(Number),
    });
    expect(submitted?.password).toBe(password);
    expect(
      await page.evaluate(() => [Object.keys(localStorage).filter(key => key !== 'foodguard-permission-onboarding-' + 'a0000000-0000-4000-8000-000000000001').length, sessionStorage.length]),
    ).toEqual([0, 0]);
  });
}

test('UI-02A invalid credentials, network failure, request pending and pending orphanage access', async ({
  page,
}) => {
  await page.goto('/login');
  await page
    .getByLabel('Email address', { exact: true })
    .fill('synthetic@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill(password);
  let release: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/auth/login', async (route) => {
    await waiting;
    await route.fulfill({
      status: 401,
      json: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid credentials or session.',
      },
    });
  });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Please wait…' }),
  ).toBeDisabled();
  release!();
  await expect(page.getByRole('alert')).toContainText(
    'Invalid credentials or session.',
  );
  await page.route('**/api/v1/auth/login', (route) => route.abort('failed'));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Server Busy!',
  );
  const pending = {
    ...fixtureUser,
    role: 'ORPHANAGE',
    approval: 'PENDING',
    verified: false,
  };
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({
      json: {
        data: {
          accessToken: 'ui-test-access',
          csrfToken: 'ui-test-csrf',
          user: pending,
        },
      },
    }),
  );
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({ json: { data: pending } }),
  );
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/account/status');
});

test('UI-02A registration failure preserves inputs and maps server field errors to their step', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/register', (route) =>
    route.fulfill({
      status: 400,
      json: {
        code: 'VALIDATION_ERROR',
        message: 'Please review your registration details.',
        details: [{ field: 'email', message: 'Enter a valid email address.' }],
      },
    }),
  );
  await page.goto('/register/donor');
  await fillRegistrationAccount(page, 'synthetic@example.invalid', password);
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Synthetic donor');
  await page
    .getByLabel('Indian mobile number', { exact: true })
    .fill('9876543210');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await selectRegistrationPoint(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('checkbox', { name: /I agree to FoodGuard/ }).check();
    await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Your account details' }),
  ).toBeVisible();
  await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(
    'synthetic@example.invalid',
  );
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(
    password,
  );
  await expect(
    page.getByText('Enter a valid email address.', { exact: true }),
  ).toBeVisible();
});

test('UI-02A photo, mobile reflow, role persistence and reduced motion', async ({
  page,
}) => {
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of ['/login', '/register', '/register/orphanage']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const clipped = await page
        .locator('main input, main button, main h1, main p, main label')
        .evaluateAll((elements) =>
          elements
            .filter((element) => {
              const box = element.getBoundingClientRect();
              return (
                box.width > 0 && (box.left < -1 || box.right > innerWidth + 1)
              );
            })
            .map((element) => element.textContent?.slice(0, 50)),
        );
      expect(clipped, `${route} at ${width}px`).toEqual([]);
      if (route === '/login' && [390, 1440].includes(width))
        await page.screenshot({
          path: `test-results/auth-ui/login-${width}.png`,
          fullPage: true,
        });
      if (route === '/register/orphanage' && width === 1440)
        await page.screenshot({
          path: 'test-results/auth-ui/registration-desktop.png',
          fullPage: true,
        });
    }
  }
  await page.getByRole('link', { name: 'Change role' }).click();
  await expect(page.getByRole('radio', { name: /^Orphanage/ })).toBeChecked();
  const donor = page.getByRole('radio', { name: /^Donor/ });
  await donor.focus();
  await donor.press('ArrowDown');
  await expect(page.getByRole('radio', { name: /^Orphanage/ })).toBeChecked();
  await page.goto('/register/admin');
  await expect(page).toHaveURL('/register');
  await expect(page.getByRole('radio')).toHaveCount(3);
  expect(
    await page
      .locator('.auth-experience')
      .evaluate((element) => getComputedStyle(element).backgroundImage),
  ).toContain('community-donations');
  expect(await page.locator('.auth-step-body').count()).toBe(0);
  expect(
    await page
      .locator('.auth-carousel-pagination i')
      .first()
      .evaluate((element) => getComputedStyle(element).animationName),
  ).toBe('none');
});

test('UI-02A unavailable map tiles never assign a default registration point', async ({
  page,
}) => {
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.abort('failed'),
  );
  await page.goto('/register/donor');
  await fillRegistrationAccount(page, 'synthetic@example.invalid', password);
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Synthetic donor');
  await page
    .getByLabel('Indian mobile number', { exact: true })
    .fill('9876543210');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText(
    'Map tiles could not load.',
  );
  await expect(
    page.getByRole('button', { name: 'Use map center', exact: true }),
  ).toBeDisabled();
  await expect(page.getByText('Location confirmed', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Where you make a difference' }),
  ).toBeVisible();
});

test('UI-02A carousel advances, pauses on hover and focus and allows manual control', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/login');
  const carousel = page.getByRole('region', { name: 'FoodGuard capabilities' });
  await expect(
    carousel.getByRole('heading', { name: 'Smart food distribution' }),
  ).toBeVisible();
  await expect(
    carousel.getByRole('heading', { name: 'Connected deliveries' }),
  ).toBeVisible({ timeout: 10000 });
  await carousel.hover();
  // A full real interval is necessary for the negative autoplay assertions.
  // Browser-native Motion animation timelines are not controlled by page.clock.
  await page.waitForTimeout(7300);
  await expect(
    carousel.getByRole('heading', { name: 'Connected deliveries' }),
  ).toBeVisible();
  await carousel
    .getByRole('button', { name: 'Show feature: Intelligent monitoring' })
    .click();
  await expect(carousel.getByText('Live telemetry is planned')).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(7300);
  await expect(
    carousel.getByRole('heading', { name: 'Intelligent monitoring' }),
  ).toBeVisible();
  await carousel
    .getByRole('button', { name: 'Pause feature carousel' })
    .click();
  await expect(
    carousel.getByRole('button', { name: 'Play feature carousel' }),
  ).toBeVisible();
});
