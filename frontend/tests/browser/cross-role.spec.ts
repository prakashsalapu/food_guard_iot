import {
  test,
  expect as assertions,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fixtureMapTiles } from '../registration';

const expect = assertions.configure({ timeout: 25000 });
const api = 'http://localhost:5084/api/v1';
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<
  string,
  string
>;
test.skip(
  process.env.FG_BROWSER_TEST !== 'yes',
  'Use the isolated backend browser runner.',
);

async function login(page: Page, role: 'ADMIN' | 'DONOR' | 'ORPHANAGE' | 'VOLUNTEER') {
  await page.goto(role === 'ADMIN' ? '/admin/login' : '/login');
  await page.getByLabel(role === 'ADMIN' ? 'Admin email' : 'Email address', { exact: true }).fill(accounts[role]);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.FG_TEST_PASSWORD!);
  const response = page.waitForResponse(
    (r) => r.url() === api + '/auth/login' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: role === 'ADMIN' ? 'Sign in to administration' : 'Sign in', exact: true }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  await expect(page).toHaveURL('/' + role.toLowerCase() + '/dashboard');
}
async function token(request: APIRequestContext, role: string) {
  const result = await request.post(api + '/auth/login', {
    headers: { Origin: 'http://localhost:5184' },
    data: { email: accounts[role], password: process.env.FG_TEST_PASSWORD },
  });
  expect(result.status()).toBe(200);
  return (await result.json()).data.accessToken as string;
}

test('Phase 7C donor tracking, recipient handover and device registry', async ({
  browser,
  request,
}) => {
  test.setTimeout(300000);
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () =>
      browser.newContext({
        baseURL: 'http://localhost:5184',
        viewport: { width: 320, height: 800 },
      }),
    ),
  );
  const [admin, donor, org, rider] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  async function send(
    jwt: string,
    path: string,
    status: number,
    body?: object,
    method = body ? 'POST' : 'GET',
  ) {
    const r = await request.fetch(api + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + jwt,
        'Idempotency-Key': randomUUID(),
      },
      data: body,
    });
    expect(r.status(), method + ' ' + path).toBe(status);
    return status === 204 ? undefined : (await r.json()).data;
  }
  try {
    await Promise.all([admin, donor, org, rider].map(fixtureMapTiles));
    await login(rider, 'VOLUNTEER');
    await login(admin, 'ADMIN');
    await login(donor, 'DONOR');
    await login(org, 'ORPHANAGE');
    const adminJwt = await token(request, 'ADMIN');
    const donorJwt = await token(request, 'DONOR');
    const orgJwt = await token(request, 'ORPHANAGE');
    const volunteer = await token(request, 'VOLUNTEER');
    const otherDonor = await token(request, 'DONOR_OUTSIDER');
    await admin.goto('/admin/devices');
    await admin.getByRole('button', { name: 'Register device' }).click();
    await admin.getByLabel('Device code').fill('SIM-7C');
    await admin.getByLabel('Device mode').selectOption('SIMULATED');
    await admin.getByLabel('Secret-manager reference').fill('demo/test-device');
    await admin.getByLabel('ADC maximum').fill('4095');
    await admin.getByRole('button', { name: 'Register', exact: true }).click();
    await expect(
      admin.getByRole('status').getByText('Device registered.'),
    ).toBeVisible();
    await admin.getByLabel('Search code or device UUID').fill('sim-7c');
    await admin.getByRole('button', { name: 'Apply filters' }).click();
    await admin.getByRole('link', { name: 'View device' }).click();
    await expect(admin.getByRole('heading', { name: 'SIM-7C' })).toBeVisible();
    await expect(
      admin.getByText('Connectivity', { exact: true }),
    ).toBeVisible();
    expect(await admin.getByText('demo/test-device').count()).toBe(0);
    const id = admin.url().split('/').at(-1)!;
    expect((await send(adminJwt, '/admin/devices/' + id, 200)).id).toBe(id);
    await send(donorJwt, '/admin/devices/' + id, 403);
    const filtered = await send(
      adminJwt,
      '/admin/devices?search=' + id + '&enabled=true&mode=SIMULATED&limit=1',
      200,
    );
    expect(filtered.map((d: { id: string }) => d.id)).toEqual([id]);
    await admin.getByRole('button', { name: 'Disable device' }).click();
    await admin.getByLabel('Reason').fill('Synthetic device check');
    await admin.getByRole('button', { name: 'Confirm change' }).click();
    await expect(admin.getByText('Disabled', { exact: true })).toBeVisible();
    await admin.getByRole('button', { name: 'Activate device' }).click();
    await admin.getByLabel('Reason').fill('Synthetic device cleared');
    await admin.getByRole('button', { name: 'Confirm change' }).click();
    await expect(admin.getByText('Enabled', { exact: true })).toBeVisible();

    const lot = await send(donorJwt, '/donations', 201, {
      category: 'RICE_BIRYANI',
      description: 'Cross-role fixture',
      quantity: '4',
      unit: 'SERVING',
      allergens: ['UNKNOWN'],
      storageHistory: 'Synthetic fixture',
      preparedAt: new Date(Date.now() - 3600000).toISOString(),
      useBy: new Date(Date.now() + 86400000).toISOString(),
      pickupPoint: { lat: 12, lng: 77 },
      pickupAddress: 'Synthetic cross-role pickup',
    });
    const reservation = await send(
      orgJwt,
      '/donations/' + lot.id + '/requests',
      201,
      {},
    );
    const job = '/deliveries/' + reservation.deliveryId;
    await send(
      volunteer,
      '/volunteers/me/availability',
      200,
      { available: true },
      'PATCH',
    );
    await send(volunteer, job + '/claim', 200, {});
    await send(otherDonor, job, 403);
    await send(adminJwt, job + '/device-assignment', 403, { code: 'SIM-7C' });
    const pairing = await send(volunteer, job + '/device-assignment', 201, {
      code: 'SIM-7C',
    });
    await send(
      adminJwt,
      job + '/device-assignment?assignmentId=' + randomUUID(),
      409,
      undefined,
      'DELETE',
    );
    await admin.reload();
    await admin.getByRole('button', { name: 'Release device' }).click();
    await admin.getByRole('button', { name: 'Confirm release' }).click();
    await expect(admin.getByText('Device assignment released.')).toBeVisible();
    const pairedAgain = await send(volunteer, job + '/device-assignment', 201, {
      code: 'SIM-7C',
    });
    expect(pairedAgain.assignmentId).not.toBe(pairing.assignmentId);
    await send(
      adminJwt,
      job + '/device-assignment?assignmentId=' + pairing.assignmentId,
      409,
      undefined,
      'DELETE',
    );
    await send(volunteer, job + '/heading', 200, {});
    await rider.goto('/volunteer/delivery?id=' + reservation.deliveryId);
    await expect(rider.getByRole('list', { name: 'Delivery progress' }).getByText('Heading to Pickup', { exact: true })).toBeVisible();
    await send(volunteer, job + '/pickup', 200, {
      checklist: { identityChecked: true, packagingInspected: true },
      packagingCondition: 'INTACT',
    });
    const detail = await send(volunteer, job, 200);
    await send(volunteer, job + '/location', 201, {
      consent: true,
      lat: 12.001,
      lng: 77.001,
      accuracyM: 10,
      capturedAt: detail.pickupAt,
    });
    await send(otherDonor, job + '/location', 403);
    await send(adminJwt, job + '/receipt', 403, {
      otp: '000000',
      inspection: 'Fixture',
      quantity: '4',
      unit: 'SERVING',
    });

    await donor.route('https://tile.openstreetmap.org/**', (route) =>
      route.abort(),
    );
    await donor.goto('/donor/deliveries/' + reservation.deliveryId);
    await expect(
      donor.getByText('Assigned volunteer: Synthetic VOLUNTEER', { exact: true }),
    ).toBeVisible();
    await expect(
      donor.getByRole('link', { name: 'OpenStreetMap contributors' }),
    ).toBeVisible();
    await expect(donor.getByText(/Volunteer location /)).toBeVisible();
    await org.goto('/orphanage/deliveries');
    await org.getByRole('link', { name: 'View delivery' }).click();
    await expect(org.getByText(/Receipt is blocked/)).toBeVisible();
    await expect(
      org.getByRole('button', { name: 'Confirm receipt' }),
    ).toHaveCount(0);
    await org.getByRole('button', { name: 'Reject food' }).click();
    await expect(
      org.getByRole('button', { name: 'Record rejection' }),
    ).toBeDisabled();
    await org.getByLabel('Inspection').fill('Inspected the full fixture lot');
    await org.getByLabel('Reason').fill('Packaging damaged');
    await org
      .getByLabel('Disposal outcome')
      .fill('Returned to the fixture donor');
    await org.getByRole('button', { name: 'Record rejection' }).click();
    await expect(
      org.getByText('Packaging damaged', { exact: true }),
    ).toBeVisible();
    await donor.reload();
    await expect(
      donor.getByText('Returned to the fixture donor', { exact: true }),
    ).toBeVisible();
    await send(donorJwt, job + '/location', 409);
    await org.goto('/orphanage/received');
    await expect(
      org.getByRole('heading', { name: 'No received donations' }),
    ).toBeVisible();
    await org.goto('/admin/devices');
    await expect(org).toHaveURL('/unauthorized');
    for (const page of [admin, donor, org, rider])
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
