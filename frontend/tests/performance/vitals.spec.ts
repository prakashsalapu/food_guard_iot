import { expect, test } from '@playwright/test';

test('local production homepage: five cold-context samples at mobile and desktop widths', async ({ browser }) => {
  for (const width of [390, 1440]) {
    const samples = [];
    for (let sample = 0; sample < 5; sample++) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      try {
        await page.route('**/api/**', route => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Synthetic anonymous session' } }));
        await page.addInitScript(() => {
          const metrics = { lcpMs: 0, cls: 0, inpMs: null as number | null };
          (window as unknown as { qaVitals: typeof metrics }).qaVitals = metrics;
          let sessionStart = 0, previousShift = 0, sessionValue = 0;
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) metrics.lcpMs = entry.startTime;
          }).observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver(list => {
            for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput: boolean; value: number }>) {
              if (entry.hadRecentInput) continue;
              if (entry.startTime - previousShift > 1000 || entry.startTime - sessionStart > 5000) { sessionStart = entry.startTime; sessionValue = 0; }
              previousShift = entry.startTime; sessionValue += entry.value; metrics.cls = Math.max(metrics.cls, sessionValue);
            }
          }).observe({ type: 'layout-shift', buffered: true });
          new PerformanceObserver(list => {
            for (const entry of list.getEntries() as Array<PerformanceEntry & { interactionId?: number }>)
              if (entry.interactionId) metrics.inpMs = Math.max(metrics.inpMs ?? 0, entry.duration);
          }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
        });
        await page.goto('http://localhost:5189/');
        await page.locator('h1').waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1000);
        const faq = page.locator('details summary').first();
        for (let i = 0; i < 6; i++) { await faq.click(); await page.waitForTimeout(100); }
        const metrics = await page.evaluate(() => (window as unknown as { qaVitals: { lcpMs: number; cls: number; inpMs: number | null } }).qaVitals);
        expect(metrics.lcpMs).toBeGreaterThan(0);
        samples.push(metrics);
      } finally { await context.close(); }
    }
    console.log(JSON.stringify({ build: process.env.FG_PERF_BASELINE === 'yes' ? 'before' : 'after', width, samples, note: 'Local production bundle, headless Edge, no throttling; synthetic interactions, not field INP. Null means no event above the 16ms observation threshold.' }));
  }
});
