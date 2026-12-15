import { expect, test } from '@playwright/test';

test('fresh anonymous login loads Google without API or browser console errors', async ({ page }) => {
  const errors: string[] = [];
  const failedResponses: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.type() === 'warning' && message.text().includes('initialize() is called multiple times'))
      errors.push(message.text());
  });
  page.on('response', response => {
    if (response.url().includes('/api/v1/') && response.status() >= 400)
      failedResponses.push(`${new URL(response.url()).pathname}: ${response.status()}`);
  });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google. Opens in new tab' })).toBeVisible({ timeout: 20000 });
  expect(failedResponses).toEqual([]);
  expect(errors).toEqual([]);
});
