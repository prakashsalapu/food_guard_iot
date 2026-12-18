import { test, expect as assertions, type Page } from '@playwright/test';
import { fixtureMapTiles } from '../registration';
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
  await page.getByLabel('Quantity (servings)', { exact: true }).fill('4');
  await page.getByLabel('Preparation time').fill('2026-01-01T12:00');
  await page
    .getByLabel('Declared use-by')
    .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
  await page.getByLabel('Allergens', { exact: true }).fill('Milk');
  await page.getByLabel('Storage history').fill('Refrigerated');
  await page
    .getByLabel('Pickup address')
    .fill('Fixture kitchen, north entrance');
  await fixtureMapTiles(page);
  await page.context().grantPermissions(['geolocation'], { origin: 'http://localhost:5184' });
  await page.context().setGeolocation({ latitude: 12, longitude: 77 });
  await page.getByRole('button', { name: 'Use my current location', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm pickup', exact: true }).click();

}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
test('Phase 6C allocation workflow with two authenticated organizations', async ({ page: donor, browser }) => {
  test.setTimeout(300000);
  await login(donor, 'DONOR');
  const context = await browser.newContext({ baseURL: 'http://localhost:5184', viewport: { width: 320, height: 800 } });
  const org = await context.newPage();
  try {
    await login(org, 'ORPHANAGE');
    await org.goto('/account/profile/edit');
    await org.getByLabel('Maximum servings', { exact: true }).fill('12');
    await org.getByRole('button', { name: 'Save profile', exact: true }).click();
    await expect(org).toHaveURL('/account/profile');
    await donor.setViewportSize({ width: 320, height: 800 });
    await fillLot(donor, 'Lentil tray');
    await fits(donor);
    await donor.getByRole('button', { name: 'Publish donation', exact: true }).click();
    await expect(donor).toHaveURL(/\/donor\/donations\/[0-9a-f-]+$/);
    const lot = donor.url().split('/').at(-1)!;
    await donor.getByRole('link', { name: 'Edit donation', exact: true }).click();
    await donor.getByLabel('Food description').fill('Roasted lentil tray');
    await donor.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(donor.getByRole('heading', { name: 'Roasted lentil tray', exact: true })).toBeVisible();
    await org.goto('/orphanage/nearby');
    await org.getByRole('link', { name: 'Roasted lentil tray', exact: true }).click();
    await expect(org.getByText('Fixture kitchen, north entrance', { exact: true })).toHaveCount(0);
    await org.getByRole('button', { name: 'Request full lot', exact: true }).click();
    await org.getByRole('button', { name: 'Confirm request full lot', exact: true }).click();
    await expect(org).toHaveURL(/\/orphanage\/requests\/[0-9a-f-]+$/);
    await org.getByRole('button', { name: 'Cancel reservation', exact: true }).click();
    await org.getByLabel('Reason', { exact: true }).fill('Synthetic reservation withdrawal');
    await org.getByRole('button', { name: 'Confirm cancel reservation', exact: true }).click();
    await donor.goto('/donor/donations/' + lot);
    await donor.getByRole('button', { name: 'Cancel donation', exact: true }).click();
    await donor.getByLabel('Reason', { exact: true }).fill('Kitchen withdrawn');
    await donor.getByRole('button', { name: 'Confirm cancel donation', exact: true }).click();
    await expect(donor.locator('[data-status="CANCELLED"]').first()).toBeVisible();
    await fits(donor); await fits(org);
    await org.goto('/donor/create-donation');
    await expect(org).toHaveURL('/unauthorized');
  } finally { await context.close(); }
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
  expect(response.status(), 'Authenticated isolated media fixture upload').toBe(201);
  await expect(page.getByAltText('Donor-provided food photo')).toBeVisible();
  await page.getByRole('link', { name: 'Edit donation', exact: true }).click();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  const deletion = page.waitForResponse(
    (r) => r.url().includes('/photos/') && r.request().method() === 'DELETE',
  );
  await page.getByRole('button', { name: 'Save changes' }).click();
  expect((await deletion).status()).toBe(204);
  await expect(
    page.getByRole('heading', { name: 'Image verification lot', exact: true }),
  ).toBeVisible();
  await expect(page.getByAltText('Donor-provided food photo')).toHaveCount(0);
});
