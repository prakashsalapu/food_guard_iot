import { expect, test } from '@playwright/test';

for (const width of [320, 360, 768, 1440]) test(`food details theme layout at ${width}px`, async ({ page }) => {
  page.on('pageerror', error => console.log(error.message));
  await page.setViewportSize({ width, height: 900 });
  await page.route('**/food-preview', route => route.fulfill({ contentType: 'text/html', body: '<html><body><div id="preview"></div></body></html>' }));
  await page.goto('/food-preview');
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)');
    const refresh = (await load('/@react-refresh')).default;
    refresh.injectIntoGlobalHook(window);
    Object.assign(window, { $RefreshReg$: () => {}, $RefreshSig$: () => (type: unknown) => type, __vite_plugin_react_preamble_installed__: true });
    const React = (await load('/node_modules/.vite/deps/react.js')).default;
    const { createRoot } = (await load('/node_modules/.vite/deps/react-dom_client.js')).default;
    const source = await (await fetch('/src/food/FoodDisplay.tsx')).text();
    const routerPath = source.match(/from "([^"]*react-router-dom[^"]*)"/)![1];
    const { MemoryRouter } = await load(routerPath);
    const { FoodDetails } = await load('/src/food/FoodDisplay.tsx');
    const { Action } = await load('/src/food/Details.tsx');
    const actionSource = await (await fetch('/src/food/Details.tsx')).text();
    const queryPath = actionSource.match(/from "([^"]*tanstack_react-query[^"]*)"/)![1];
    const { QueryClient, QueryClientProvider } = await load(queryPath);
    await load('/src/index.css');
    await load('/src/theme/theme.css');
    await load('/src/volunteer/volunteer.css');
    const food = { description: 'Fresh meals', quantity: '8', unit: 'KG', category: 'COOKED', foodTags: ['Vegetarian'], status: 'AVAILABLE', useBy: '2030-01-01T12:00:00Z' };
    createRoot(document.getElementById('preview')).render(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(MemoryRouter, null, React.createElement('div', { className: 'volunteer-device-monitoring' }, React.createElement(FoodDetails, { food: { description: 'Fresh meals', quantity: '8', unit: 'KG', status: 'AVAILABLE', useBy: '2030-01-01T12:00:00Z', preparedAt: '2029-12-31T12:00:00Z', pickupAddress: 'Full pickup address, village, district, postal code' } }, React.createElement(Action, { title: 'Request food', description: '', food, perform: () => new Promise(() => {}) }))))));
  });
  const details = page.locator('.food-display--details');
  if (width >= 768) {
    const card = await details.boundingBox();
    const image = await details.locator('.food-display-image').boundingBox();
    expect(Math.abs(image!.height - (card!.height - 2))).toBeLessThanOrEqual(1);
  }
  await expect(details.getByRole('heading', { name: 'Fresh meals' })).toBeVisible();
  await expect(details.getByText('Full pickup address, village, district, postal code')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.getByRole('button', { name: 'Request food', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Request food' });
  await expect(dialog).toHaveCSS('padding', '20px');
  await expect(dialog.getByText('Confirm your food reservation')).toHaveCount(0);
  await expect(dialog.getByText('Available for reservation')).toHaveCount(0);
  await expect(dialog.locator('.food-request-summary')).toHaveCSS('padding', '12px');
  await expect(dialog.locator('.food-request-content')).toHaveCSS('gap', '16px');
  await expect(dialog.locator('.food-request-summary__photo')).toHaveCSS('width', '72px');
  await expect(dialog.locator('.food-request-summary__photo')).toHaveCSS('height', '72px');
  await expect(dialog.locator('.food-request-summary__photo')).toHaveText('');
  await expect(dialog.locator('.food-request-summary__photo svg')).toBeVisible();
  await expect(dialog.getByText('Donor-declared use-by')).toBeVisible();
  await expect(dialog.locator('.food-request-info svg')).toBeVisible();

  await expect(dialog.getByText('Vegetarian', { exact: false })).toBeVisible();
  await dialog.screenshot({ path: test.info().outputPath('request-light.png') });
  const dialogLight = await dialog.boundingBox();
  const light = await details.boundingBox();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  expect(await details.boundingBox()).toEqual(light);
  expect(await dialog.boundingBox()).toEqual(dialogLight);
  await dialog.screenshot({ path: test.info().outputPath('request-dark.png') });
  const buttons = dialog.locator('.fg-delivery-dialog-actions button');
  expect((await buttons.nth(0).boundingBox())?.height).toBe((await buttons.nth(1).boundingBox())?.height);
  await dialog.getByRole('button', { name: 'Confirm request' }).click();
  await expect(dialog.getByRole('button', { name: /Submitting/ })).toBeDisabled();
  await expect(details.locator('.food-display-facts')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
