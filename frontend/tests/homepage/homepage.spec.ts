import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/health'))
      return route.fulfill({ json: { data: { status: 'ok' } } });
    if (path.endsWith('/auth/csrf'))
      return route.fulfill({
        json: { data: { csrfToken: 'public-test-only' } },
      });
    return route.fulfill({
      status: 401,
      json: { code: 'UNAUTHENTICATED', message: 'No session.' },
    });
  });
});

test('public previews, keyboard tabs, workflow, FAQ and existing auth routes', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Good food deserves a better destination.',
  );
  expect(await page.locator('main section[id]').evaluateAll((sections) =>
    sections.map((section) => section.id).filter((id) =>
      ['home', 'how-it-works', 'features', 'technology', 'impact', 'faq'].includes(id),
    ),
  )).toEqual(['home', 'how-it-works', 'features', 'technology', 'impact', 'faq']);
  for (const id of ['home', 'how-it-works', 'features', 'technology', 'impact', 'faq']) {
    const link = page.locator(`.home-desktop-nav a[href="#${id}"]`);
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'location');
  }
  await page.locator('#technology').scrollIntoViewIfNeeded();
  await expect(page.locator('.home-desktop-nav a[href="#technology"]')).toHaveAttribute('aria-current', 'location');
  await page.locator('#how-it-works').scrollIntoViewIfNeeded();
  await expect(page.locator('.home-desktop-nav a[href="#how-it-works"]')).toHaveAttribute('aria-current', 'location');
  await page.getByRole('button', { name: /05 Monitor the journey/ }).click();
  await expect(
    page.getByRole('region', { name: 'Selected workflow step' }),
  ).toContainText('Monitoring integration planned');
  const donorTab = page.getByRole('tab', { name: 'Donor', exact: true });
  await donorTab.click();
  await donorTab.press('ArrowRight');
  await expect(
    page.getByRole('tab', { name: 'Orphanage', exact: true }),
  ).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText(
    'Find nearby food, reserve donations and review incoming deliveries.',
  );
  await page.getByRole('tab', { name: 'Orphanage', exact: true }).press('End');
  await expect(page.getByRole('tabpanel')).toContainText('Device monitoring');
  await page
    .getByText('Does monitoring guarantee that food is safe?', { exact: true })
    .click();
  await expect(page.locator('details[open]')).toContainText(
    'cannot certify food safety',
  );
  expect(await page.locator('a[href="/register/admin"]').count()).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/homepage/desktop.png',
    fullPage: true,
  });
  await page.getByRole('link', { name: 'Donate Food', exact: true }).click();
  await expect(page).toHaveURL(/\/register\/donor$/);
  await expect(page.getByRole('heading', { name: 'Choose your role' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Donor/ })).toBeChecked();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('mobile drawer contains focus, closes on Escape and follows section links', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Open navigation' });
  await trigger.click();
  const menu = page.getByRole('dialog', { name: 'Mobile navigation' });
  await expect(menu).toBeVisible();
  await page
    .getByRole('button', { name: 'Close navigation' })
    .press('Shift+Tab');
  expect(
    await menu.evaluate((dialog) => dialog.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await menu.getByRole('link', { name: /How It Works/ }).click();
  await expect(menu).not.toBeVisible();
  await expect(page).toHaveURL(/#how-it-works$/);
  await page.screenshot({
    path: 'test-results/homepage/mobile.png',
    fullPage: true,
  });
});

test('responsive reflow and reduced motion at small, tablet and desktop widths', async ({
  page,
}) => {
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    // Inspect actual element bounds too: overflow:clip must not hide layout defects.
    const overflowing = await page
      .locator('main a, main button, main h1, main h2, main p, [role="tab"]')
      .evaluateAll((elements) =>
        elements
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return (
              rect.width > 0 &&
              (rect.left < -1 || rect.right > window.innerWidth + 1)
            );
          })
          .map((element) => element.textContent?.slice(0, 70)),
      );
    expect(overflowing, `content at ${width}px`).toEqual([]);
    expect(
      await page
        .locator('.home-tech-connection')
        .first()
        .evaluate(
          (element) => getComputedStyle(element, '::after').animationName,
        ),
    ).toBe('none');
  }
});

test('planned technology architecture remains readable in order', async ({ page }) => {
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const section = page.locator('#technology');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toContainText('PLANNED IoT ARCHITECTURE');
    await expect(section).toContainText('BME280Box temperature & humidity');
    await expect(section).toContainText('DS18B20Probe temperature');
    await expect(section).toContainText('MQ-2Experimental gas readings');
    await expect(section).toContainText('Live telemetry & automated alerts Planned');
    await expect(section.locator('.home-safety-note')).toHaveText(/Environmental monitoring supports risk awareness\. It does not establish that food is safe to consume\. Hardware integration, live telemetry and automated alerts are planned\./);
    const diagram = section.locator('.home-tech-diagram');
    await expect(diagram).toContainText(/BME280.*DS18B20.*MQ-2.*Buzzer.*ESP32.*Supabase Edge Function.*HTTPS telemetry.*Supabase database.*FoodGuard backend.*Dashboard and notifications/s);
    const outside = await diagram.locator('*').evaluateAll((elements) => elements.some((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1);
    }));
    expect(outside, `diagram at ${width}px`).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

