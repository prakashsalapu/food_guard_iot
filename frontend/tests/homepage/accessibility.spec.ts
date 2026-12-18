import { expect, test } from '@playwright/test';
import { contrastIssues } from '../accessibility';

for (const path of ['/', '/login', '/register', '/register/donor', '/register/orphanage', '/register/volunteer', '/admin/login']) {
  test(`flat-surface text contrast and reflow: ${path}`, async ({ page }) => {
    await page.route('**/api/**', route => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Synthetic anonymous session' } }));
    await page.goto(path);
    await page.locator('h1').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 375, 390, 440, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `reflow at ${width}`).toBe(true);
      expect(await contrastIssues(page), `text contrast at ${path}, ${width}`).toEqual([]);
    }
  });
}
