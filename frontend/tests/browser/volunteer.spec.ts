import {
  test,
  expect as assertions,
  type BrowserContext,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';

const expect = assertions.configure({ timeout: 25000 });
test.skip(
  process.env.FG_BROWSER_TEST !== 'yes',
  'Use the isolated backend browser runner.',
);
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<
  string,
  string
>;
const api = 'http://localhost:5084/api/v1';

async function actor(context: BrowserContext, role: string) {
  const result = await context.request.post(api + '/auth/login', {
    headers: { Origin: 'http://localhost:5184' },
    data: { email: accounts[role], password: process.env.FG_TEST_PASSWORD },
  });
  expect(result.ok()).toBeTruthy();
  const {
    data: { accessToken },
  } = await result.json();
  return { headers: { Authorization: 'Bearer ' + accessToken } };
}

test('Phase 7B volunteer claim, pickup, GPS and history', async ({
  page,
  browser,
}) => {
  test.setTimeout(300000);
  await page.setViewportSize({ width: 320, height: 780 });
  const setup = await browser.newContext();
  try {
    const donor = await actor(setup, 'DONOR'),
      org = await actor(setup, 'ORPHANAGE');
    const admin = await actor(setup, 'ADMIN'),
      rival = await actor(setup, 'VOLUNTEER_RIVAL');
    async function reserve(address: string) {
      const lot = await setup.request.post(api + '/donations', {
        ...donor,
        data: {
          category: 'RICE_BIRYANI',
          description: 'Synthetic rice',
          quantity: '4',
          unit: 'SERVING',
          allergens: ['UNKNOWN'],
          storageHistory: 'Synthetic fixture',
          preparedAt: new Date(Date.now() - 3600000).toISOString(),
          useBy: new Date(Date.now() + 86400000).toISOString(),
          pickupPoint: { lat: 12, lng: 77 },
          pickupAddress: address,
        },
      });
      expect(lot.status()).toBe(201);
      const id = (await lot.json()).data.id;
      const result = await setup.request.post(
        api + '/donations/' + id + '/requests',
        {
          headers: { ...org.headers, 'Idempotency-Key': randomUUID() },
          data: {},
        },
      );
      expect(result.status()).toBe(201);
      return (await result.json()).data.deliveryId as string;
    }
    const main = await reserve('Synthetic pickup entrance');
    const history = await reserve('Synthetic historical pickup');
    const challenged = await reserve('Synthetic contested pickup');
    const registered = await setup.request.post(api + '/admin/devices', {
      ...admin,
      data: {
        code: 'SIM-BROWSER',
        mode: 'SIMULATED',
        credentialRef: 'demo/device',
        adcMax: 4095,
      },
    });
    expect(registered.status()).toBe(201);
    expect(
      (
        await setup.request.patch(api + '/volunteers/me/availability', {
          ...rival,
          data: { available: true },
        })
      ).ok(),
    ).toBeTruthy();

    await page.goto('/login');
    await page
      .getByLabel('Email address', { exact: true })
      .fill(accounts.VOLUNTEER);
    await page
      .getByLabel('Password', { exact: true })
      .fill(process.env.FG_TEST_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL('/volunteer/dashboard');
    await page
      .getByRole('switch', { name: 'Available for deliveries' })
      .click();
    await expect(
      page.getByRole('switch', { name: 'Available for deliveries' }),
    ).toBeChecked();
    await page.goto('/volunteer/tasks');
    await page.getByLabel('Search radius (metres)').fill('500');
    await page.getByRole('button', { name: 'Apply radius' }).click();
    await expect(
      page.getByText('0 m away', { exact: true }),
    ).toHaveCount(3);
    await expect(page.getByText('Synthetic contested pickup')).toHaveCount(0);
    await page.goto('/volunteer/tasks?taskId=' + challenged);
    await page.getByRole('region', { name: 'Selected task' }).getByRole('button', { name: 'Review and claim', exact: true }).click();
    const confirm = page.getByRole('button', { name: 'Confirm claim' });
    await expect(confirm).toBeEnabled();
    await page.route(
      '**/deliveries/' + challenged + '/claim',
      async (route) => {
        const winner = await setup.request.post(
          api + '/deliveries/' + challenged + '/claim',
          {
            headers: { ...rival.headers, 'Idempotency-Key': randomUUID() },
            data: {},
          },
        );
        expect(winner.status()).toBe(200);
        await route.continue();
      },
      { times: 1 },
    );
    const losingClaim = page.waitForResponse(response => response.url().endsWith('/' + challenged + '/claim') && response.request().method() === 'POST');
    await confirm.click();
    expect((await losingClaim).status()).toBe(409);
    await expect(
      page.getByRole('button', { name: 'Review and claim' }),
    ).toHaveCount(2);

    await page.goto('/volunteer/tasks?taskId=' + history);
    await page.getByRole('region', { name: 'Selected task' }).getByRole('button', { name: 'Review and claim', exact: true }).click();
    await confirm.click();
    await expect(page).toHaveURL(/\/volunteer\/delivery\?id=/);
    await expect(page.getByText('Synthetic historical pickup')).toBeVisible();
    const canceled = await setup.request.post(
      api + '/deliveries/' + history + '/cancel',
      { ...org, data: { reason: 'Synthetic cancellation' } },
    );
    expect(canceled.ok()).toBeTruthy();
    await page.goto('/volunteer/history');
    await page.getByLabel('Delivery status').selectOption('CANCELLED');
    await expect(
      page.getByRole('link', { name: 'View delivery' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'View delivery' }).click();
    await expect(page.locator('[data-status="CANCELLED"]').first()).toBeVisible();
    await page.goto('/volunteer/tasks');
    await page.goto('/volunteer/tasks?taskId=' + main);
    await page.getByRole('region', { name: 'Selected task' }).getByRole('button', { name: 'Review and claim', exact: true }).click();
    await confirm.click();
    await page.route('https://tile.openstreetmap.org/**', (route) =>
      route.abort(),
    );
    await expect(page.getByText('Synthetic pickup entrance')).toBeVisible();
    await expect(page.getByText('Synthetic recipient entrance')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'OpenStreetMap contributors' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Head to pickup', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await page.getByLabel('Device code').fill('SIM-BROWSER');
    await page
      .getByRole('button', { name: 'Pair device', exact: true })
      .click();
    await expect(page.getByText('SIM-BROWSER', { exact: true })).toBeVisible();
    await page.getByLabel('I verified the donor and lot').check();
    await page.getByLabel('I inspected the packaging').check();
    await page.getByLabel('The packaging is intact').check();
    await page
      .getByRole('button', { name: 'Confirm pickup', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Confirm', exact: true })
      .click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Pickup confirmed' }),
    ).toBeVisible();
    const pickupTime = await page
      .locator('.rider-activity time').nth(1)
      .getAttribute('datetime');
    expect(pickupTime).toBeTruthy();
    await expect
      .poll(() => Date.now(), { timeout: 60000 })
      .toBeGreaterThan(Date.parse(pickupTime!));
    await page
      .context()
      .grantPermissions(['geolocation'], { origin: 'http://localhost:5184' });
    await page
      .context()
      .setGeolocation({ latitude: 12.001, longitude: 77.001 });
    const location = page.waitForResponse(
      (r) =>
        r.url().endsWith('/' + main + '/location') &&
        r.request().method() === 'POST',
      { timeout: 25000 },
    );
    await page.getByRole('button', { name: 'Start sharing location' }).click();
    expect((await location).status()).toBe(201);
    await expect(
      page.getByText('Last location update', { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Stop sharing location' }).click();
    await page.addInitScript(() => {
      navigator.geolocation.watchPosition = (_success, error) => {
        setTimeout(
          () =>
            error?.({
              code: 1,
              message: 'Denied',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            }),
          0,
        );
        return 1;
      };
    });
    await page.reload();
    await page.getByRole('button', { name: 'Start sharing location' }).click();
    await expect(page.getByText(/Location permission denied/)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.goto('/volunteer/monitoring');
    await expect(page.getByText('SIM-BROWSER', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Temperature (°C)' }),
    ).toBeVisible();
    await expect(
      page.getByText('Simulated delivery', { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.goto('/admin/devices');
    await expect(page).toHaveURL('/unauthorized');
  } finally {
    await setup.close();
  }
});
