import { test, expect, type Page } from '@playwright/test';
test.use({ navigationTimeout: 60000 });
test.beforeEach(() => { test.setTimeout(360000); });
const ready = { timeout: 35000 };

test.skip(process.env.FG_BROWSER_TEST !== 'yes', 'Use the isolated development database runner.');
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}');
async function login(page: Page, role: string) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email address', { exact: true }).fill(accounts[role]);
  await page.getByLabel('Password', { exact: true }).fill(process.env.FG_TEST_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`/${role.toLowerCase()}/dashboard`, { timeout: 35000 });
}

test('Donor overhaul: responsive settings and independent role sessions', async ({ browser }, info) => {
  test.setTimeout(360000);
  const contexts = await Promise.all(['DONOR', 'ORPHANAGE', 'VOLUNTEER'].map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map(context => context.newPage()));
  try {
    for (const [index, role] of (process.env.FG_CAPTURE_BASELINE === 'yes' ? ['DONOR'] : ['DONOR', 'ORPHANAGE', 'VOLUNTEER']).entries()) await login(pages[index], role);
    const donor = pages[0];
    for (const width of [320, 390]) {
      await donor.setViewportSize({ width, height: 844 });
      await donor.goto('/account/profile', { waitUntil: 'domcontentloaded' });
      await expect(donor.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible(ready);
      await expect(donor.getByRole('heading', { name: 'Personal information' })).toBeVisible(ready);
      await donor.screenshot({ path: info.outputPath(`${process.env.FG_CAPTURE_BASELINE === 'yes' ? 'before' : 'after'}-settings-${width}.png`), fullPage: true });
    }
    if (process.env.FG_CAPTURE_BASELINE === 'yes') return;
    for (const page of pages) {
      await page.goto('/account/profile', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible(ready);
      for (const width of [320, 360, 375, 390, 412, 430, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const name of ['Profile', 'Notifications', 'Privacy', 'Security']) {
          const tab = page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true });
          await expect(tab).toBeInViewport();
          await tab.click();
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
        }
      }
      await page.goto(`/${page === pages[0] ? 'donor' : page === pages[1] ? 'orphanage' : 'volunteer'}/dashboard`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeAttached(ready);
      for (const width of [320, 360, 375, 390, 412, 430, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      }
    }
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('Donor overhaul: orphanage page layouts', async ({ browser }, info) => {
  test.setTimeout(600000);
  const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const page = await context.newPage();
  try {
    await login(page, 'ORPHANAGE');
    for (const path of ['/orphanage/dashboard', '/orphanage/nearby', '/orphanage/requests', '/orphanage/allocated', '/orphanage/deliveries', '/orphanage/received', '/orphanage/notifications', '/account/profile']) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('.fg-shell')).toBeVisible(ready);
      await page.screenshot({ path: info.outputPath(`orphanage-${path.split('/').at(-1)}.png`), fullPage: true });
      for (const width of [320, 360, 375, 390, 414, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      }
    }
  } finally { await context.close(); }
});
