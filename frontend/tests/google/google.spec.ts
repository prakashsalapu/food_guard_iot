import { expect, test } from '@playwright/test';
import { fixtureMapTiles, selectRegistrationPoint } from '../registration';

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
          for (const choice of ['Close test chooser', 'Choose test identity']) {
            const control = document.createElement('button');
            control.textContent = choice;
            control.onclick = () => {
              options.click_listener();
              if (choice === 'Choose test identity') config.callback({credential: 'signed-fixture-' + config.nonce});
            };
            host.append(control);
          }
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
      expect(req.postDataJSON()).toEqual({ role: 'ORPHANAGE', displayName: next.displayName, adultContact: 'Synthetic contact',
        servicePoint: { lat: expect.any(Number), lng: expect.any(Number) } });
      issued = true;
      return route.fulfill({ json: { data: { step: 'authenticated', user, accessToken: 'foodguard-test-access', csrfToken: 'test-csrf' } } });
    }
    if (path === '/me') {
      expect(issued).toBe(true);
      expect(req.headers().authorization).toBe('Bearer foodguard-test-access');
      return route.fulfill({ json: { data: user } });
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/register/orphanage');
  await page.getByRole('button', { name: 'Close test chooser' }).click();
  await expect(page.getByText(/If it closed or was blocked/)).toBeVisible();
  expect(credentials).toBe(0);
  await page.getByRole('button', { name: 'Restart Google sign-in' }).click();
  await expect.poll(() => starts).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Choose test identity' }).click();
  await expect(page).toHaveURL('/register/google');
  await page.reload();
  await expect(page.getByLabel('Organization name')).toHaveValue(next.displayName);
  await expect(page.getByText(next.email)).toBeVisible();
  await page.getByLabel('Adult contact').fill('Synthetic contact');
  await selectRegistrationPoint(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/account/status');
  await expect(page.getByRole('heading', { name: 'Awaiting approval' })).toBeVisible();
  expect(credentials).toBe(1);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
