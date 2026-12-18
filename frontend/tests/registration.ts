import { expect, type Page } from '@playwright/test';

// Test-only tile fixture. Prevents automated requests to the public tile provider.
export async function fixtureMapTiles(page: Page) {
  await page.route(/^https:\/\/(?:[a-z]\.)?tile\.openstreetmap\.org\//, (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/+sAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
}

export async function selectRegistrationPoint(page: Page) {
  const change = page.getByRole('button', { name: 'Change', exact: true });
  if (await change.isVisible()) await change.click();
  const map = page.getByRole('region', { name: 'Service location map' });
  await expect(map).toBeVisible();
  await map.focus();
  // Leaflet keyboard panning/zooming works without numeric coordinate entry.
  for (let index = 0; index < 8; index++) await map.press('+');
  const choose = page.getByRole('button', {
    name: 'Use map center',
    exact: true,
  });
  await expect(choose).toBeEnabled();
  await choose.click();
  await page.getByRole('button', { name: /^Confirm (pickup|location)$/ }).click();
  await expect(
    page.locator('.fg-location-confirmed'),
  ).toBeVisible();
}

export async function fillRegistrationAccount(
  page: Page,
  email: string,
  password: string,
) {
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}
