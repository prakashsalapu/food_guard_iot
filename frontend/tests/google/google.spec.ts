import { expect, test } from '@playwright/test';
import { fixtureMapTiles, selectRegistrationPoint } from '../registration';

test('Google button is centered on desktop and mobile', async ({ page }) => {
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = { accounts: { id: {
      initialize() {},
      renderButton(host, options) {
        const button = document.createElement('button');
        button.textContent = 'Continue with Google';
        button.style.width = options.width + 'px';
        button.dataset.size = options.size;
        host.append(button);
      }
    } } };`,
  }));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/google/start')) return route.fulfill({ json: { data: { flowId: 'ad010000-0000-4000-8000-000000000001', clientId: 'ui-test-client', nonce: 'test-nonce' } } });
    return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session.' } });
  });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 384, height: 704 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/login');
    const button = page.getByRole('button', { name: 'Continue with Google' });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('data-size', 'large');
    const social = await page.locator('.auth-social').boundingBox();
    const control = await button.boundingBox();
    expect(social).not.toBeNull();
    expect(control).not.toBeNull();
    expect(Math.abs((social!.x + social!.width / 2) - (control!.x + control!.width / 2))).toBeLessThanOrEqual(1);
    expect(control!.width).toBeLessThanOrEqual(social!.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('Google popup cancellation, role preservation, reload and session acceptance with fixture transport', async ({ page }) => {
  const flowId = 'ad010000-0000-4000-8000-000000000001';
  const user = { id: flowId, role: 'ORPHANAGE', verified: true, approval: 'PENDING' };
  const next = { step: 'onboard', email: 'adult@example.invalid', displayName: 'Test organization' };
  let issued = false;
  let credentials = 0;
  let starts = 0;
  await fixtureMapTiles(page);
  // Intercept the SDK download at the browser boundary. No Google account or external network is used.
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'application/javascript',
    body: `let config;
      window.google = { accounts: { id: {
        initialize(options) { config = options; },
        renderButton(host, options) {
          const control = document.createElement('button');
          control.textContent = 'Continue with Google';
          control.style.width = options.width + 'px';
          let cancelled = false;
          control.onclick = () => {
            if (cancelled) config.callback({credential: 'signed-fixture-' + config.nonce});
            cancelled = true;
          };
          host.append(control);
        }
      } } };`,
  }));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    if (path === '/auth/csrf') return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session.' } });
    if (path === '/auth/google/start') {
      starts++;
      return route.fulfill({ json: { data: { flowId, clientId: 'ui-test-client', nonce: 'nonce-' + starts } } });
    }
    if (path.startsWith('/auth/google/')) expect(req.headers()['x-google-flow']).toBe(flowId);
    if (path === '/auth/google/credential') {
      credentials++;
      expect(req.postDataJSON()).toEqual({ credential: 'signed-fixture-nonce-' + starts });
      return route.fulfill({ json: { data: next } });
    }
    if (path === '/auth/google/context') return route.fulfill({ json: { data: next } });
    if (path === '/auth/google/register') {
      expect(req.postDataJSON()).toEqual({ policyAccepted: true, address: expect.any(String), role: 'ORPHANAGE', displayName: next.displayName, adultContact: '9876543210',
        servicePoint: { lat: expect.any(Number), lng: expect.any(Number) } });
      issued = true;
      return route.fulfill({ json: { data: { step: 'authenticated', user, accessToken: 'foodguard-test-access', csrfToken: 'test-csrf' } } });
    }
    if (path === '/location/reverse') return route.fulfill({ json: { data: { address: 'Test address' } } });
    if (path === '/me') {
      expect(issued).toBe(true);
      expect(req.headers().authorization).toBe('Bearer foodguard-test-access');
      return route.fulfill({ json: { data: user } });
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/register/orphanage');
  const button = page.getByRole('button', { name: 'Continue with Google' });
  await expect(button).toBeVisible();
  await expect(button).toHaveCount(1);
  expect(starts).toBe(1);
  expect(credentials).toBe(0);
  await button.click(); // Google closes a cancelled chooser without delivering a credential.
  expect(credentials).toBe(0);
  await button.click();
  expect(starts).toBe(1);
  await expect(page).toHaveURL('/register/google');
  await page.reload();
  await expect(page.getByLabel('Organization name')).toHaveValue(next.displayName);
  await expect(page.getByText(next.email)).toBeVisible();
  await page.getByLabel('Mobile Number').fill('9876543210');
  await selectRegistrationPoint(page);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/orphanage/dashboard');
  expect(credentials).toBe(1);
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(['foodguard-notification-sound', `foodguard-permission-onboarding-${flowId}`]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});
