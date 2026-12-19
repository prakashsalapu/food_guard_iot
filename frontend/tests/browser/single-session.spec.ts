import { expect, test } from '@playwright/test';
import { io } from 'socket.io-client';

test.skip(process.env.FG_BROWSER_TEST !== 'yes', 'Use the isolated backend verification runner.');
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS || '{}') as Record<string, string>;
const password = process.env.FG_TEST_PASSWORD || '';
const api = 'http://localhost:5084/api/v1';
const origin = 'http://localhost:5184';

for (const role of ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const) {
  test(`Single active session: ${role} replacement and concurrent login`, async ({ browser }) => {
    test.setTimeout(180000);
    const first = await browser.newContext();
    const second = await browser.newContext();
    const raceA = await browser.newContext();
    const raceB = await browser.newContext();
    let liveSocket: ReturnType<typeof io> | undefined;
    try {
      const login = async (context: typeof first) => {
        const page = await context.newPage();
        page.on('pageerror', error => console.error('Browser page error:', error.stack));
        await page.goto('/login');
        await page.getByLabel('Email address', { exact: true }).fill(accounts[role]!);
        await page.getByLabel('Password', { exact: true }).fill(password);
        const response = page.waitForResponse(res => res.url().endsWith('/auth/login') && res.request().method() === 'POST');
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        const result = await response;
        expect(result.status()).toBe(200);
        const data = (await result.json()).data as { accessToken: string; csrfToken: string };
        await expect(page).toHaveURL(new RegExp(`/${role.toLowerCase()}/dashboard`));
        return { page, ...data };
      };
      const old = await login(first);
      const oldCookie = (await first.cookies(`${api}/auth/logout`)).find(cookie => cookie.name === 'fg_refresh')?.value;
      expect(oldCookie).toBeTruthy();
      const otherTab = await first.newPage();
      otherTab.on('pageerror', error => console.error('Browser page error:', error.stack));
      await otherTab.goto(old.page.url());
      await expect(otherTab).toHaveURL(new RegExp(`/${role.toLowerCase()}/dashboard`));
      await expect(otherTab.locator('.fg-welcome-heading')).toBeVisible({ timeout: 30000 });
      const liveToken = await otherTab.evaluate(async () => { const path = '/src/auth/store.ts'; return (await import(path)).useAuth.getState().accessToken as string; });
      liveSocket = io('http://localhost:5084', { path: '/api/socket.io', auth: { accessToken: liveToken }, transports: ['websocket'], reconnection: false });
      await new Promise<void>((resolve, reject) => { liveSocket!.once('connect', resolve); liveSocket!.once('connect_error', reject); });
      const replacementEvent = new Promise<void>(resolve => liveSocket!.once('session-replaced', resolve));
      const disconnection = new Promise<void>(resolve => liveSocket!.once('disconnect', () => resolve()));
      const current = await login(second);
      await Promise.all([replacementEvent, disconnection]);
      await expect(old.page.getByRole('heading', { name: 'Session ended' })).toBeVisible({ timeout: 30000 });
      await expect(otherTab.getByRole('heading', { name: 'Session ended' })).toBeVisible({ timeout: 30000 });
      const revoked = await first.request.get(`${api}/me`, { headers: { Authorization: `Bearer ${old.accessToken}` } });
      expect(revoked.status()).toBe(401);
      expect((await revoked.json()).code).toBe('SESSION_REPLACED');
      for (const response of [await first.request.get(`${api}/auth/csrf`, { headers: { Origin: origin } }), await first.request.post(`${api}/auth/refresh`, { headers: { Origin: origin, 'X-CSRF-Token': old.csrfToken } })]) {
        expect(response.status()).toBe(401);
        expect((await response.json()).code).toBe('SESSION_REPLACED');
      }
      const staleSocket = io('http://localhost:5084', { path: '/api/socket.io', auth: { accessToken: old.accessToken }, transports: ['websocket'], reconnection: false });
      try {
        const error = await new Promise<Error>((resolve, reject) => { staleSocket.once('connect_error', resolve); staleSocket.once('connect', () => reject(new Error('Revoked socket connected'))); });
        expect(error.message).toBe('UNAUTHENTICATED');
      } finally { staleSocket.disconnect(); }
      const privateQueries = await old.page.evaluate(async () => { const path = '/src/lib/query-client.ts'; const module = await import(path); return module.queryClient.getQueryCache().findAll().filter((query: { queryKey: readonly unknown[] }) => query.queryKey[0] === 'private').length; });
      expect(privateQueries).toBe(0);
      expect((await first.request.post(`${api}/auth/logout`, { headers: { Origin: origin, Authorization: `Bearer ${old.accessToken}`, 'X-CSRF-Token': old.csrfToken } })).status()).toBe(401);
      expect((await second.request.get(`${api}/me`, { headers: { Authorization: `Bearer ${current.accessToken}` } })).status()).toBe(200);
      await old.page.reload();
      await expect(old.page.getByRole('heading', { name: 'Session ended' })).toBeVisible();
      const results = await Promise.all([raceA, raceB].map(context => context.request.post(`${api}/auth/login`, { headers: { Origin: origin }, data: { email: accounts[role], password } })));
      expect(results.map(response => response.status())).toEqual([200, 200]);
      const tokens = await Promise.all(results.map(async response => (await response.json()).data.accessToken as string));
      const access = await Promise.all([raceA, raceB].map((context, i) => context.request.get(`${api}/me`, { headers: { Authorization: `Bearer ${tokens[i]}` } })));
      expect(access.map(response => response.status()).sort()).toEqual([200, 401]);
      await expect(current.page.getByRole('heading', { name: 'Session ended' })).toBeVisible({ timeout: 30000 });
      const winner = access[0]!.status() === 200 ? raceA : raceB;
      const other = winner === raceA ? raceB : raceA;
      const offlinePage = await winner.newPage();
      offlinePage.on('pageerror', error => console.error('Browser page error:', error.stack));
      offlinePage.on('console', message => { if (message.type() === 'error') console.error('Browser console error:', message.text()); });
      await offlinePage.goto('/app');
      await expect(offlinePage).toHaveURL(new RegExp(`/${role.toLowerCase()}/dashboard`));
      await expect(offlinePage.locator('.fg-welcome-heading')).toBeVisible({ timeout: 30000 });
      await winner.setOffline(true);
      // Allow the monitor's bounded reconnect attempts to expire before recovery.
      await offlinePage.waitForTimeout(8500);
      const newer = await other.request.post(`${api}/auth/login`, { headers: { Origin: origin }, data: { email: accounts[role], password } });
      expect(newer.status()).toBe(200);
      await winner.setOffline(false);
      await expect(offlinePage.getByRole('heading', { name: 'Session ended' })).toBeVisible({ timeout: 30000 });
    } finally { liveSocket?.disconnect(); await Promise.all([first.close(), second.close(), raceA.close(), raceB.close()]); }
  });
}
