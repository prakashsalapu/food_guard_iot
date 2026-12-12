import { test, expect as assertions, type Page } from '@playwright/test';
const expect = assertions.configure({ timeout: 25000 });
test.skip(
  process.env.FG_BROWSER_TEST !== 'yes',
  'Use the isolated backend browser runner.',
);
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<
  string,
  string
>;
async function login(page: Page, role: string) {
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill(accounts[role]);
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.FG_TEST_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/' + role.toLowerCase() + '/dashboard');
}
async function fillLot(page: Page, name: string) {
  await page.goto('/donor/create-donation');
  await page.getByLabel('Food description').fill(name);
  await page.getByLabel('Lot quantity').fill('4');
  await page.getByLabel('Preparation time').fill('2026-01-01T12:00');
  await page
    .getByLabel('Declared use-by')
    .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
  await page.getByLabel('Allergens', { exact: true }).fill('Milk');
  await page.getByLabel('Storage history').fill('Refrigerated');
  await page
    .getByLabel('Pickup address')
    .fill('Fixture kitchen, north entrance');
  await page.getByRole('button', { name: 'Use registered location' }).click();
  await expect(page.getByLabel('Latitude', { exact: true })).toHaveValue('12');
}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
test('Phase 6C allocation workflow with two authenticated organizations', async ({
  page: donor,
  browser,
}) => {
  test.setTimeout(300000);
  await login(donor, 'DONOR');
  const org = await browser.newPage({
    baseURL: 'http://localhost:5184',
    viewport: { width: 320, height: 740 },
  });
  try {
    await login(org, 'ORPHANAGE');
    await org.goto('/account/profile/edit');
    await org.getByLabel('Maximum servings', { exact: true }).fill('12');
    await org.getByRole('button', { name: 'Save profile' }).click();
    await expect(
      org.getByText('12 serving (0 reserved)', { exact: true }),
    ).toBeVisible();
    await donor.setViewportSize({ width: 320, height: 740 });
    await fillLot(donor, 'Lentil tray');
    await donor
      .context()
      .grantPermissions(['geolocation'], { origin: 'http://localhost:5184' });
    await donor
      .context()
      .setGeolocation({ latitude: 12.0001, longitude: 77.0001 });
    await donor
      .getByRole('button', { name: 'Use my current location' })
      .click();
    await expect(donor.getByLabel('Latitude', { exact: true })).toHaveValue(
      '12.0001',
    );
    await donor.route('https://tile.openstreetmap.org/**', (r) => r.abort());
    await donor.getByRole('button', { name: 'Show map' }).click();
    const map = donor.getByRole('region', { name: 'Pickup location map' });
    await expect(
      map.getByRole('link', { name: 'OpenStreetMap contributors' }),
    ).toBeVisible();
    await map.click({ position: { x: 80, y: 80 } });
    await expect(donor.getByLabel('Latitude', { exact: true })).not.toHaveValue(
      '12',
    );
    await donor
      .getByRole('button', { name: 'Use registered location' })
      .click();
    await fits(donor);
    await donor.getByRole('button', { name: 'Publish donation' }).click();
    await expect(
      donor.getByRole('heading', { name: 'Lentil tray', exact: true }),
    ).toBeVisible();
    const lot = donor.url().split('/').at(-1)!;
    await donor
      .getByRole('link', { name: 'Edit donation', exact: true })
      .click();
    await donor.getByLabel('Food description').fill('Roasted lentil tray');
    await donor.getByRole('button', { name: 'Save changes' }).click();
    await expect(donor.getByText('Donation details updated.')).toBeVisible();
    await org.goto('/orphanage/nearby');
    await org.getByLabel('Search radius (metres)').fill('1000');
    await org.getByRole('button', { name: 'Apply filters' }).click();
    await expect(org.getByText('About 0 m away')).toBeVisible();
    await org.route('https://tile.openstreetmap.org/**', (r) => r.abort());
    await org.getByRole('button', { name: 'Show map' }).click();
    await expect(
      org.getByRole('region', { name: 'Search area map' }),
    ).toBeVisible();
    await fits(org);
    await org.getByRole('link', { name: 'Roasted lentil tray' }).click();
    await expect(org.getByText('Fixture kitchen, north entrance')).toHaveCount(
      0,
    );
    await org
      .getByRole('button', { name: 'Request full lot', exact: true })
      .click();
    await org.getByRole('button', { name: 'Confirm request full lot' }).click();
    await expect(
      org.getByRole('heading', { name: 'Allocated full lot' }),
    ).toBeVisible();
    const requestUrl = org.url();
    await org.getByRole('link', { name: 'View donation', exact: true }).click();
    await expect(
      org.getByText('Fixture kitchen, north entrance'),
    ).toBeVisible();
    await expect(
      org.getByRole('button', { name: 'Request full lot' }),
    ).toHaveCount(0);
    await org.goto('/orphanage/allocated');
    await expect(org.getByRole('link', { name: 'View request' })).toBeVisible();
    await donor.goto('/donor/dashboard');
    await expect(
      donor.getByRole('row').filter({ hasText: 'Reserved' }),
    ).toContainText('4 servings');
    await donor.goto('/donor/requests');
    await donor.getByRole('link', { name: 'View request' }).click();
    await expect(
      donor.getByText('Awaiting claim', { exact: true }),
    ).toBeVisible();
    await expect(
      donor.getByRole('button', { name: 'Cancel reservation' }),
    ).toHaveCount(0);
    await donor.goto('/donor/donations/' + lot + '/edit');
    await expect(
      donor.getByRole('heading', { name: 'Editing unavailable' }),
    ).toBeVisible();
    await org.goto('/orphanage/dashboard');
    await expect(
      org.getByRole('row').filter({ hasText: '12 servings' }),
    ).toContainText('4 servings');
    await org.goto(requestUrl);
    await org
      .getByRole('button', { name: 'Cancel reservation', exact: true })
      .click();
    await org
      .getByLabel('Reason', { exact: true })
      .fill('Capacity needed elsewhere');
    await org
      .getByRole('button', { name: 'Confirm cancel reservation' })
      .click();
    await expect(
      org.getByRole('heading', { name: 'Food request', exact: true }),
    ).toBeVisible();
    await expect(
      org.getByRole('button', { name: 'Cancel reservation', exact: true }),
    ).toHaveCount(0);
    await org.goto('/orphanage/nearby?radiusM=1000');
    await org.getByRole('link', { name: 'Roasted lentil tray' }).click();
    await donor.goto('/donor/donations/' + lot);
    await donor
      .getByRole('button', { name: 'Cancel donation', exact: true })
      .click();
    await donor.getByLabel('Reason', { exact: true }).fill('Kitchen withdrawn');
    await donor
      .getByRole('button', { name: 'Confirm cancel donation' })
      .click();
    await expect(donor.getByText('Kitchen withdrawn')).toBeVisible();
    await expect(
      donor.getByRole('button', { name: 'Cancel donation', exact: true }),
    ).toHaveCount(0);
    await org
      .getByRole('button', { name: 'Request full lot', exact: true })
      .click();
    await org.getByRole('button', { name: 'Confirm request full lot' }).click();
    await expect(org.getByText(/Access denied/).first()).toBeVisible();
    await org.getByRole('link', { name: 'Return to donations' }).click();
    await expect(org).toHaveURL(/radiusM=1000/);
    await expect(org.getByText('No matching donations')).toBeVisible();
    await org.goto('/donor/create-donation');
    await expect(org).toHaveURL('/unauthorized');
  } finally {
    await org.close();
  }
});
test('Phase 6C actual private image upload and removal', async ({ page }) => {
  test.setTimeout(120000);
  await login(page, 'DONOR');
  await fillLot(page, 'Image verification lot');
  const picker = page.locator('input[type=file]');
  await picker.setInputFiles({
    name: 'invalid.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('invalid'),
  });
  await expect(
    page.getByText('Select one JPEG or PNG up to 5 MiB.'),
  ).toBeVisible();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await picker.setInputFiles({
    name: 'fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  });
  await expect(page.getByAltText('Selected food photo preview')).toBeVisible();
  const upload = page.waitForResponse(
    (r) => r.url().endsWith('/photos') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Publish donation' }).click();
  const response = await upload;
  expect(response.status(), 'Actual food photo provider upload').toBe(201);
  await expect(page.getByAltText('Donor’s food photo')).toBeVisible();
  await page.getByRole('link', { name: 'Edit donation', exact: true }).click();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  const deletion = page.waitForResponse(
    (r) => r.url().includes('/photos/') && r.request().method() === 'DELETE',
  );
  await page.getByRole('button', { name: 'Save changes' }).click();
  expect((await deletion).status()).toBe(204);
  await expect(
    page.getByRole('heading', { name: 'Image verification lot' }),
  ).toBeVisible();
  await expect(page.getByAltText('Donor’s food photo')).toHaveCount(0);
});
