import { test, expect } from '@playwright/test';
import { contrastIssues } from '../accessibility';

for (const role of ['DONOR', 'VOLUNTEER', 'ORPHANAGE', 'ADMIN']) {
  test(`${role} profile picture layout and controls`, async ({ page }) => {
    const user = { id: 'a0000000-0000-4000-8000-000000000001', role, approval: 'APPROVED', verified: true };
    let imageUrl: string | null = null;
    let uploadFails = false;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7d8AAAAASUVORK5CYII=', 'base64');
    const profile = () => ({ displayName: 'Test User', adultContact: '9000000000', address: null, imageUrl, servicePoint: { lat: 15, lng: 30 }, available: false, capacities: [] });
    await page.route('**/api/**', route => {
      const request = route.request(); const path = new URL(request.url()).pathname;
      if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { data: { csrfToken: 'test' } } });
      if (path.endsWith('/auth/refresh')) return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'No session' } });
      if (path.endsWith('/auth/login')) return route.fulfill({ json: { data: { accessToken: 'test', csrfToken: 'test', user } } });
      if (path.endsWith('/me/profile/image') && request.method() === 'POST') { if (uploadFails) return route.fulfill({ status: 503, json: { code: 'TEMPORARILY_UNAVAILABLE', message: 'Image upload failed.' } }); imageUrl = '/me/profile/image'; return route.fulfill({ json: { data: profile() } }); }
      if (path.endsWith('/me/profile/image') && request.method() === 'DELETE') { imageUrl = null; return route.fulfill({ json: { data: profile() } }); }
      if (path.endsWith('/me/profile/image')) return imageUrl ? route.fulfill({ status: 200, contentType: 'image/png', body: png }) : route.fulfill({ status: 404 });
      if (path.endsWith('/me/profile')) return route.fulfill({ json: { data: profile() } });
      if (path.endsWith('/me')) return route.fulfill({ json: { data: user } });
      if (path.endsWith('/me/sessions')) return route.fulfill({ json: { data: [] } });
      return route.fulfill({ json: { data: [], nextCursor: null } });
    });
    await page.goto('/login');
    await page.getByLabel('Email address', { exact: true }).fill('test@example.invalid');
    await page.getByLabel('Password', { exact: true }).fill('test-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: /Account settings for/ }).click();
    await expect(page.locator('.fg-profile-avatar').first()).toHaveText('TU');
    for (const width of [320, 375, 390, 440, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await contrastIssues(page), `${role} profile text contrast at ${width}`).toEqual([]);
    }
    await page.getByRole('link', { name: 'Edit profile' }).click();
    for (const width of [320, 375, 390, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png });
    const canvas = page.locator('canvas[aria-label="Square crop preview"]');
    await expect(canvas).toBeVisible();
    expect(await canvas.evaluate((node: HTMLCanvasElement) => [node.width, node.height])).toEqual([512, 512]);
    await page.getByLabel('Zoom').fill('2');
    await page.getByRole('button', { name: 'Upload picture' }).click();
    await expect(page.getByText('Profile picture updated.')).toBeVisible();
    await expect(page.locator('.fg-profile-avatar img').first()).toBeVisible();
    uploadFails = true;
    await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Upload picture' }).click();
    await expect(page.getByText('Image upload failed.')).toBeVisible();
    await expect(page.locator('.fg-profile-avatar img').first()).toBeVisible();
    await page.getByRole('button', { name: 'Cancel crop' }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('.fg-profile-avatar').first()).toHaveText('TU');
    await page.locator('input[type=file]').setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('bad') });
    await expect(page.getByText('Choose a JPEG, PNG, GIF or WebP image up to 5 MB.')).toBeVisible();
  });
}
