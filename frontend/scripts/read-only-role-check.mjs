/* global process, URL, setTimeout, document, requestAnimationFrame, console */
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

// Reuse the existing signed-in tabs. This runner never submits forms, marks
// notifications read, reloads tabs, or signs in/out of application accounts.
const browser = await chromium.connectOverCDP(process.env.FOODGUARD_CDP ?? 'http://127.0.0.1:9333');
const pages = browser.contexts()[0].pages();
const output = 'test-results/full-web-readonly';
await mkdir(output, { recursive: true });
const roles = [
  { tab: 0, role: 'orphanage', paths: ['dashboard', 'allocated', 'nearby', 'requests', 'deliveries', 'received', 'history'] },
  { tab: 1, role: 'admin', paths: ['dashboard', 'users', 'donations', 'requests', 'volunteers', 'deliveries', 'notifications', 'monitoring', 'settings', 'devices'] },
  { tab: 2, role: 'donor', paths: ['dashboard', 'requests', 'create-donation', 'donations', 'deliveries', 'history'] },
  { tab: 3, role: 'volunteer', paths: ['dashboard', 'tasks', 'delivery', 'monitoring', 'history'] },
];
const results = [];
try {
  for (const entry of roles) {
    const page = pages[entry.tab];
    if (!page?.url().startsWith('http://localhost:5173/')) throw new Error(`Expected existing local ${entry.role} tab`);
    const errors = [];
    page.on('pageerror', error => errors.push({ type: 'pageerror', message: error.message }));
    page.on('response', response => {
      if (response.url().includes('/api/v1/') && response.status() >= 400)
        errors.push({ type: 'http', path: new URL(response.url()).pathname, status: response.status() });
    });
    for (const path of [...entry.paths.map(path => `/${entry.role}/${path}`), '/account/profile']) {
      const start = errors.length;
      const navigation = page.locator(`a[href="${path}"]`).first();
      await navigation.click({ timeout: 10000 });
      await page.waitForURL(url => url.pathname === path);
      await page.locator('main').waitFor();
      const settled = await page.evaluate(async () => {
        const { queryClient } = await import('/src/lib/query-client.ts');
        const started = Date.now();
        while (queryClient.isFetching() && Date.now() - started < 15000)
          await new Promise(resolve => setTimeout(resolve, 100));
        return queryClient.isFetching() === 0;
      });
      const measurements = [];
      for (const width of [360, 390, 768, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
        const measure = await page.evaluate(() => {
          const root = document.documentElement;
          return { client: root.clientWidth, scroll: root.scrollWidth, overflow: [...document.querySelectorAll('main *,header *')].filter(el => {
            const r = el.getBoundingClientRect(); return r.width > 0 && r.right > root.clientWidth + 1;
          }).slice(0, 8).map(el => ({ tag: el.tagName, class: el.className, right: Math.round(el.getBoundingClientRect().right) })) };
        });
        measurements.push({ width, ...measure });
        if (path.endsWith('/dashboard') || measure.scroll > measure.client)
          await page.screenshot({ path: `${output}/${entry.role}-${path.split('/').pop()}-${width}.png`, fullPage: true });
      }
      const text = await page.locator('main').innerText();
      const result = { role: entry.role, path, settled, heading: await page.locator('h1').allTextContents(), measurements, errors: errors.slice(start), visibleFailure: /Service is unavailable|unexpected response|Unable to connect|Access denied/.test(text) };
      results.push(result);
      console.log(JSON.stringify(result));
      await writeFile(`${output}/results.json`, JSON.stringify(results, null, 2));
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
} finally {
  await browser.close();
}
