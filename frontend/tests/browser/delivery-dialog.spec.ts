import { expect, test } from '@playwright/test';

for (const width of [320, 360, 768, 1440]) {
  test(`delivery dialogs preserve theme and submission geometry at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // Render the actual shared UI without mounting the app or contacting an API.
    await page.route('**/dialog-preview', route => route.fulfill({ contentType: 'text/html', body: '<html><head><script type="module" src="/@vite/client"></script></head><body><div id="preview"></div></body></html>' }));
    await page.goto('/dialog-preview');
    await page.evaluate(async () => {
      const load = new Function('path', 'return import(path)');
      const refresh = await load('/@react-refresh');
      refresh.default.injectIntoGlobalHook(window);
      Object.assign(window, { $RefreshReg$: () => {}, $RefreshSig$: () => (type: unknown) => type, __vite_plugin_react_preamble_installed__: true });
      const React = (await load('/node_modules/.vite/deps/react.js')).default;
      const { createRoot } = (await load('/node_modules/.vite/deps/react-dom_client.js')).default;
      const { Dialog, DeliveryDialogSummary, DeliveryLocationDisclosure, DeliverySubmitLabel } = await load('/src/components/ui/feedback.tsx');
      const { Button } = await load('/src/components/ui/foundation.tsx');
      const { ManualVerificationNotice } = await load('/src/deliveries/Enhancements.tsx');
      await load('/src/index.css');
      await load('/src/volunteer/volunteer.css');
      await load('/src/theme/theme.css');
      const h = React.createElement;
      function Preview() {
        const [pending, setPending] = React.useState(false);
        return h(Dialog, { open: true, delivery: true, title: 'Claim delivery', subtitle: 'Confirm your assignment', busy: pending, onClose: () => {} },
          h(DeliveryDialogSummary, { name: 'Milk and Bread', quantity: '5 kg', deadline: '2026-12-28T14:44:00Z' }),
          h(DeliveryLocationDisclosure),
          h('div', { className: 'rider-safety-actions' }, h(ManualVerificationNotice), h('div', { className: 'rider-concern-only' }, 'Report concern')),
          h('div', { className: 'fg-delivery-dialog-actions' },
            h(Button, { variant: 'secondary', disabled: pending }, 'Cancel'),
            h(Button, { disabled: pending, onClick: () => setPending(true) }, h(DeliverySubmitLabel, { pending, pendingText: 'Claiming…' }, 'Claim delivery'))),
          h('form', { className: 'receipt-dialog-form' }, h('label', null, 'Inspection', h('textarea', { placeholder: 'Describe the inspection' }))),
          h('input', { disabled: true, placeholder: 'Disabled input', 'aria-label': 'Disabled input' }));
      }
      createRoot(document.getElementById('preview')).render(h(Preview));
    });
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS('padding', '20px');
    await expect(dialog.locator('h2')).toHaveCSS('font-size', '20px');
    await expect(dialog.locator('h2')).toHaveCSS('font-weight', '600');
    const header = await dialog.locator('.fg-delivery-dialog-header').evaluate(node => {
      const icon = node.querySelector('.fg-delivery-dialog-icon')!.getBoundingClientRect();
      const heading = node.querySelector('h2')!.getBoundingClientRect();
      const close = node.querySelector('button')!.getBoundingClientRect();
      return { aligned: Math.abs(icon.y + icon.height / 2 - heading.y - heading.height / 2) < 1, closeRight: close.x > heading.x };
    });
    expect(header).toEqual({ aligned: true, closeRight: true });

    const geometry = () => dialog.evaluate(node => {
      const box = (element: Element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      return { dialog: box(node), actions: [...node.querySelectorAll('.fg-delivery-dialog-actions button')].map(box) };
    });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    const before = await geometry();
    const notice = page.locator('.manual-verification-notice');
    const noticeBefore = await notice.boundingBox();
    await expect(notice).toHaveCSS('padding', '12px 0px');
    await expect(notice).toHaveCSS('gap', '12px');
    await expect(notice.locator('strong')).toHaveCSS('font-weight', '600');
    await expect(notice.locator('.manual-verification-notice__icon')).toHaveCSS('width', '44px');
    await expect(notice.locator('.manual-verification-notice__icon')).toHaveCSS('height', '44px');
    expect(before.actions[0].height).toBe(before.actions[1].height);
    expect(before.actions[0].y).toBe(before.actions[1].y);
    expect(before.dialog.width).toBeLessThanOrEqual(width - 32);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    expect(await geometry()).toEqual(before);
    expect(await notice.boundingBox()).toEqual(noticeBefore);
    await expect(notice).toHaveCSS('color', 'rgb(240, 244, 241)');
    await expect(notice.locator('p')).toHaveCSS('color', 'rgb(166, 178, 170)');
    await expect(page.locator('.rider-safety-actions')).toHaveCSS('background-color', 'rgb(18, 20, 18)');
    await expect(dialog).toHaveCSS('background-color', 'rgb(18, 20, 18)');
    await expect(page.getByRole('textbox', { name: 'Inspection' })).toHaveCSS('background-color', 'rgb(30, 33, 30)');
    await expect(page.getByRole('textbox', { name: 'Inspection' })).toHaveCSS('color', 'rgb(240, 244, 241)');
    await page.getByRole('button', { name: 'Claim delivery', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Claiming…' })).toBeDisabled();
    expect(await geometry()).toEqual(before);
  });
}
