import { expect, test } from '@playwright/test';

for (const width of [360, 1440]) test(`delivery success themes and reduced motion at ${width}px`, async ({ page }) => {
  page.on('pageerror', error => console.log(error.message));
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/success-preview', route => route.fulfill({ contentType: 'text/html', body: '<html><body><div id="preview"></div></body></html>' }));
  await page.goto('/success-preview');
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const refresh = (await load('/@react-refresh')).default;
    refresh.injectIntoGlobalHook(window);
    Object.assign(window, { $RefreshReg$: () => {}, $RefreshSig$: () => (type: unknown) => type, __vite_plugin_react_preamble_installed__: true });
    const React = (await load('/node_modules/.vite/deps/react.js')).default;
    const { createRoot } = (await load('/node_modules/.vite/deps/react-dom_client.js')).default;
    const source = await (await fetch('/src/volunteer/DeliverySuccess.tsx')).text();
    const routerPath = source.match(/from "([^"]*react-router-dom[^"]*)"/)![1];
    const { MemoryRouter } = await load(routerPath);
    const { DeliverySuccess } = await load('/src/volunteer/DeliverySuccess.tsx');
    await load('/src/index.css');
    await load('/src/theme/theme.css');
    createRoot(document.getElementById('preview')).render(React.createElement(MemoryRouter, null, React.createElement(DeliverySuccess, { delivery: { description: 'Fresh meals', quantity: '8', unit: 'KG', recipientName: 'Hope home' } })));
  });
  const success = page.locator('.delivery-success');
  await expect(success.getByRole('heading', { name: 'Delivery successful!' })).toBeVisible();
  await expect(success.getByRole('link', { name: /Browse available tasks/ })).toHaveAttribute('href', '/volunteer/tasks');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  const light = await success.boundingBox();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  expect(await success.boundingBox()).toEqual(light);
  await expect(success).toHaveCSS('color', 'rgb(240, 244, 241)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(success.locator('svg')).toHaveCSS('animation-name', 'none');
  await expect(success.locator('path')).toHaveCSS('animation-name', 'none');
});
