import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import cors from 'cors';
import { env } from '../src/config/env.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { deliveryRouter } from '../src/deliveries/routes.js';
import { authError } from '../src/auth/routes.js';
import { signAccess } from '../src/auth/security.js';
import { receiptMail } from '../src/deliveries/receipts.js';
import { monitoring } from '../src/deliveries/monitoring.js';
import { startRealtime } from '../src/notifications/socket.js';
import { notificationRouter } from '../src/notifications/routes.js';
import { io, type Socket } from '../../frontend/node_modules/socket.io-client/build/esm/index.js';
import playwright, { type Browser, type Page } from '../../frontend/node_modules/playwright-core/index.js';
import type { Prisma } from '../src/generated/prisma/client.js';

// Uses the configured development database, unchanged, and always rolls back.
// No migrations, schema changes, retained accounts, mail or telemetry are created.
test('PostgreSQL and Socket.IO: supervised four-role delivery, privacy and verified handover', {
  skip: process.env.FG_MANUAL_DELIVERY_DB_TEST !== 'yes', timeout: 900000,
}, async () => {
  assert.equal(env.NODE_ENV, 'development');
  assert.equal(env.IOT_REQUIRED, false);
  assert.equal(env.SUPERVISED_DEMO, true);
  const schema = new URL(env.DATABASE_URL!).searchParams.get('schema');
  assert.match(schema ?? '', /^fg_donations_verify_[a-f0-9]{16}$/, 'Use the isolated schema runner; never write rollback fixtures to public.');
  // Routing is a controlled browser fixture here; external provider timing is
  // measured separately from delivery state synchronization.
  env.GEOCODING_API_KEY = undefined;
  const db = getPrisma();
  const original = db.$transaction;
  const rollback = new Error('ROLLBACK_DELIVERY_TEST');
  const previousMail = receiptMail.send;
  let fixtureId = '';
  let verified = false;
  try {
    await original.call(db, async tx => {
      const roles = ['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN', 'DONOR'] as const;
      const actors: Array<{ id: string; role: typeof roles[number]; token: string }> = [];
      for (const [index, role] of roles.entries()) {
        const id = randomUUID(), session = randomUUID();
        await tx.user.create({ data: { id, email: `${id}@example.invalid`, role, approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: new Date() } });
        await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,service_point,available,address) VALUES
          (${id}::uuid,${`Supervised test ${index}`},'9000000000',ST_SetSRID(ST_MakePoint(77,12),4326)::geography,true,'Synthetic test address')`;
        await tx.session.create({ data: { id: session, user_id: id, family_id: randomUUID(), refresh_digest: randomUUID(), expires_at: new Date(Date.now() + 3600000) } });
        actors.push({ id, role, token: signAccess(id, session) });
      }
      const [donor, recipient] = actors;
      await tx.capacity.create({ data: { orphanage_id: recipient!.id, unit: 'KG', maximum: '10', reserved: '1' } });
      const food = randomUUID();
      await tx.$executeRaw`INSERT INTO donations(id,donor_id,category,description,quantity,unit,allergens,storage_history,prepared_at,use_by,pickup_point,pickup_address,status)
        VALUES (${food}::uuid,${donor!.id}::uuid,'COOKED','Masala Dosa - QA Test (isolated simulation)',1,'KG',ARRAY['UNKNOWN'],'Manual inspection required',clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour',ST_SetSRID(ST_MakePoint(77,12),4326)::geography,'Synthetic pickup','RESERVED')`;
      const request = await tx.foodRequest.create({ data: { donation_id: food, orphanage_id: recipient!.id } });
      const job = await tx.delivery.create({ data: { request_id: request.id, donation_id: food, orphanage_id: recipient!.id } });
      fixtureId = job.id;

      // Bind the running HTTP/socket services to this one rollback transaction.
      const restore: Array<() => void> = [];
      function bind(object: object, key: string, replacement: unknown) {
        const record = object as Record<string, unknown>, previous = record[key];
        record[key] = replacement;
        restore.push(() => { record[key] = previous; });
      }
      let queue = Promise.resolve();
      bind(db, '$transaction', (work: (value: typeof tx) => Promise<unknown>) => {
        const result = queue.then(() => work(tx));
        queue = result.then(() => {}, () => {});
        return result;
      });
      bind(db, '$queryRaw', tx.$queryRaw.bind(tx));
      // Fixture sessions are immutable during this test. Cache their actual DB
      // records so nine socket clients do not saturate the single rollback connection.
      const sessions = new Map<string, Promise<unknown>>();
      bind(db.session, 'findUnique', (args: Prisma.SessionFindUniqueArgs) => {
        const key = String(args.where.id);
        if (!sessions.has(key)) sessions.set(key, Promise.resolve(tx.session.findUnique(args)));
        return sessions.get(key);
      });
      bind(db.delivery, 'findUnique', tx.delivery.findUnique.bind(tx.delivery));
      bind(db.notification, 'findMany', (args: Prisma.NotificationFindManyArgs) => tx.notification.findMany({ ...args, where: { AND: [args.where ?? {}, { owner_id: { in: actors.map(a => a.id) } }] } }));
      bind(db.notification, 'count', tx.notification.count.bind(tx.notification));
      bind(db.outbox, 'findMany', (args: Prisma.OutboxFindManyArgs) => tx.outbox.findMany({ ...args, where: { AND: [args.where ?? {}, { destination: `delivery:${job.id}`, sent_at: null }] } }));
      bind(db.outbox, 'updateMany', tx.outbox.updateMany.bind(tx.outbox));
      let otp = '';
      receiptMail.send = async (_email, code) => { otp = code; };
      const app = express().use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true })).use(express.json());
      app.use((_req, res, next) => { res.locals.requestId = randomUUID(); next(); });
      app.use('/api/v1', deliveryRouter);
      app.use('/api/v1', notificationRouter);
      app.use(((error, _req, res, _next) => {
        const result = authError(error, res.locals.requestId);
        res.status(result?.status ?? 500).json(result?.body ?? { code: 'TEST_INTERNAL_ERROR' });
      }) as express.ErrorRequestHandler);
      const server = app.listen(0, 'localhost');
      await once(server, 'listening');
      const address = server.address(); assert.ok(address && typeof address !== 'string');
      const base = `http://localhost:${address.port}`;
      const stop = startRealtime(server);
      const sockets: Socket[] = [];
      const seen: Array<Array<{ event: string; status?: string }>> = actors.map(() => []);
      const api = async (index: number, path: string, method = 'GET', body?: object, expected = 200) => {
        const response = await fetch(`${base}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${actors[index]!.token}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) });
        const payload = response.status === 204 ? {} : await response.json();
        assert.equal(response.status, expected, `${method} ${path}: ${payload.code ?? ''}`);
        return payload.data;
      };
      const path = `/deliveries/${job.id}`;
      let browser: Browser | undefined;
      const pages: Page[] = [];
      const browserErrors: string[] = [];
      const assertProgress = async (stage: string) => {
        console.log('Checking synchronized stage:', stage);
        for (const [index, page] of pages.entries()) {
          try { await page.locator(`[aria-label="Delivery progress"] li[aria-current="step"]`).filter({ hasText: stage }).waitFor({ timeout: 180000 }); }
          catch {
            const diagnostics = await page.evaluate(async () => {
              const queryModule = '/src/lib/query-client.ts', apiModule = '/src/auth/api.ts';
              const { queryClient } = await import(queryModule), { accountClient } = await import(apiModule);
              return { base: accountClient.defaults.baseURL, errors: queryClient.getQueryCache().getAll().map((query: { state: { error?: Error & { code?: string } } }) => ({ name: query.state.error?.name, message: query.state.error?.message, code: query.state.error?.code })) };
            });
            const stored = await tx.delivery.findUniqueOrThrow({ where: { id: job.id }, select: { status: true, checklist: true } });
            throw new Error(`${actors[index]!.role} stage ${stage}: ${(await page.locator('body').innerText()).slice(0, 1800)}; ${JSON.stringify({ diagnostics, stored, seen })}; ${browserErrors.slice(0, 6).join('; ')}`);
          }
        }
      };
      try {
        for (const [index, actor] of actors.entries()) {
          const socket = io(base, { path: '/api/socket.io', auth: { accessToken: actor.token }, transports: ['websocket'], reconnection: false });
          sockets.push(socket);
          socket.on('delivery-updated', event => seen[index]!.push({ event: 'delivery-updated', status: event.data.status }));
          socket.on('location-updated', () => seen[index]!.push({ event: 'location-updated' }));
          await new Promise<void>((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); });
        }
        assert.equal((await sockets[4]!.timeout(5000).emitWithAck('join-delivery', job.id)).ok, false);
        for (const index of [0, 1, 3]) assert.equal((await sockets[index]!.timeout(5000).emitWithAck('join-delivery', job.id)).ok, true);
        await api(0, path + '/claim', 'POST', {}, 403);
        await api(2, path + '/claim', 'POST', {});
        await api(2, path + '/pickup', 'POST', { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true }, 409);
        await api(2, path + '/transit', 'POST', {}, 409);
        assert.equal((await sockets[2]!.timeout(5000).emitWithAck('join-delivery', job.id)).ok, true);
        if (process.env.FG_DELIVERY_BROWSER_TEST === 'yes') {
          browser = await playwright.chromium.launch({ channel: 'msedge', headless: true });
          for (const actor of actors.slice(0, 4)) {
            const context = await browser.newContext({ permissions: ['local-network-access'], viewport: actor.role === 'VOLUNTEER' ? { width: 440, height: 956 } : { width: 1280, height: 900 } });
            const page = await context.newPage();
            page.on('pageerror', error => browserErrors.push(error.name + ': ' + error.message));
            page.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/v1') && response.status() >= 400) browserErrors.push(`HTTP ${response.status()} ${new URL(response.url()).origin}${new URL(response.url()).pathname}`); });
            page.on('requestfailed', request => browserErrors.push(`Request failed ${new URL(request.url()).origin}${new URL(request.url()).pathname}: ${request.failure()?.errorText}`));
            page.on('console', message => { if (message.type() === 'error' && /CORS|Access-Control|local network/i.test(message.text())) browserErrors.push(message.text()); });
            // Disable REST fallback polling so stage checks prove socket delivery.
            await page.addInitScript(() => { const interval = window.setInterval; window.setInterval = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => interval(handler, delay && delay >= 10000 ? 600000 : delay, ...args)) as typeof window.setInterval; });
            await page.route('**/delivery-test-harness', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true; import "/@vite/client";</script></head><body><main id="root" style="max-width:1100px;margin:auto;padding:16px"></main></body></html>' }));
            await page.route(/https:\/\/[^/]*tile[^/]*\//, route => route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv9sAAAAASUVORK5CYII=', 'base64') }));
            await page.route('**/api/v1/deliveries/*/route', route => route.fulfill({ json: { data: { distanceM: 1000, durationSeconds: 300, source: 'volunteer', destination: 'pickup', calculatedAt: new Date().toISOString(), lines: [[{ lat: 12, lng: 77 }, { lat: 12.001, lng: 77.001 }]] } } }));
            await page.goto(env.FRONTEND_ORIGIN + '/delivery-test-harness');
            await page.evaluate(async input => { const modulePath = '/tests/manual-delivery-harness.tsx'; const { mountDelivery } = await import(modulePath); mountDelivery(input); }, { id: actor.id, role: actor.role, token: actor.token, base, delivery: job.id });
            pages.push(page);
          }
          await assertProgress('Accepted');
          await pages[2]!.getByRole('button', { name: 'Head to pickup', exact: true }).click();
          const heading = pages[2]!.waitForResponse(response => response.url().endsWith(path + '/heading') && response.request().method() === 'POST', { timeout: 60000 });
          await pages[2]!.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
          assert.equal((await heading).status(), 200);
        } else await api(2, path + '/heading', 'POST', {});
        await assertProgress('Heading to Pickup');
        const assigned = await api(0, path);
        assert.equal(assigned.progressStatus, 'HEADING_TO_PICKUP');
        assert.equal(assigned.volunteer.displayName, 'Supervised test 2');
        assert.equal(assigned.volunteerContact, null);
        await api(4, path, 'GET', undefined, 403);
        const [clock] = await tx.$queryRaw<Array<{ at: Date }>>`SELECT clock_timestamp() AS at`;
        await api(2, path + '/location', 'POST', { lat: 12.001, lng: 77.001, accuracyM: 5, capturedAt: clock!.at.toISOString(), consent: true }, 201);
        for (const index of [0, 1, 2, 3]) assert.equal((await api(index, path + '/location')).lat, 12.001);
        await api(4, path + '/location', 'GET', undefined, 403);
        await api(4, path + '/route', 'GET', undefined, 403);
        if (env.GEOCODING_API_KEY) {
          const route = await api(0, path + '/route');
          assert.equal(route.source, 'volunteer'); assert.equal(route.destination, 'pickup');
          assert.ok(route.durationSeconds >= 0); assert.ok(route.lines.length > 0);
          assert.ok(Number.isFinite(Date.parse(route.calculatedAt)));
        }
        const collection = { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT' };
        await api(2, path + '/pickup', 'POST', collection, 409);
        // Manual confirmation remains mandatory regardless of the global setting.
        env.IOT_REQUIRED = true;
        try { await api(2, path + '/pickup', 'POST', collection, 409); }
        finally { env.IOT_REQUIRED = false; }
        if (pages.length) {
          const page = pages[2]!;
          assert.equal(await page.getByRole('button', { name: 'Confirm pickup', exact: true }).isDisabled(), true);
          for (const name of ['I verified the donor and food', 'I inspected the packaging', 'The packaging is intact', 'I manually checked the food, storage conditions and packaging for safety before pickup']) await page.getByLabel(name, { exact: true }).check();
          await page.getByRole('button', { name: 'Confirm pickup', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
        } else await api(2, path + '/pickup', 'POST', { ...collection, manualSafetyConfirmed: true });
        await assertProgress('Picked Up');
        const picked = await tx.delivery.findUniqueOrThrow({ where: { id: job.id } });
        assert.equal(picked.status, 'PICKED_UP'); assert.ok(picked.rule_id);
        // A legacy monitoring-only hold needs a real volunteer inspection, while
        // a genuine unresolved critical alert still blocks recovery.
        await tx.alert.create({ data: { delivery_id: job.id, rule_id: picked.rule_id!, cause: 'MONITORING_UNAVAILABLE', severity: 'CRITICAL' } });
        await tx.delivery.update({ where: { id: job.id }, data: { status: 'HOLD' } });
        await tx.auditLog.create({ data: { entity_type: 'DELIVERY', entity_id: job.id, from_state: 'PICKED_UP', to_state: 'HOLD', reason: 'MONITORING_UNAVAILABLE', request_id: randomUUID() } });
        assert.equal((await monitoring(tx, job.id)).critical, false);
        assert.ok((await api(2, path)).permittedActions.includes('manual-resume'));
        await api(2, path + '/manual-resume', 'POST', { manualSafetyConfirmed: false, inspection: 'Checked food' }, 400);
        const blocking = await tx.alert.create({ data: { delivery_id: job.id, rule_id: picked.rule_id!, cause: 'SPOILAGE', severity: 'CRITICAL' } });
        await api(2, path + '/manual-resume', 'POST', { manualSafetyConfirmed: true, inspection: 'Checked food and packaging' }, 409);
        await tx.alert.update({ where: { id: blocking.id }, data: { status: 'RESOLVED' } });
        await api(2, path + '/manual-resume', 'POST', { manualSafetyConfirmed: true, inspection: 'Checked food and packaging' });
        assert.equal((await tx.delivery.findUniqueOrThrow({ where: { id: job.id } })).status, 'PICKED_UP');
        assert.equal((await tx.auditLog.findFirstOrThrow({ where: { entity_id: job.id, to_state: 'RESUMED' }, orderBy: { timestamp: 'desc' } })).actor_id, actors[2]!.id);
        await api(1, path + '/hold', 'POST', { reason: 'Supervised pickup inspection review' });
        await api(2, path + '/location', 'POST', { lat: 12.001, lng: 77.001, accuracyM: 5, capturedAt: new Date().toISOString(), consent: true }, 201);
        for (const index of [0, 1, 2, 3]) {
          const held = await api(index, path);
          assert.equal(held.status, 'HOLD');
          assert.equal(held.holdReason, 'Supervised pickup inspection review');
        }
        await api(2, path + '/transit', 'POST', {}, 409);
        const safety = await tx.alert.create({ data: { delivery_id: job.id, rule_id: picked.rule_id!, cause: 'SPOILAGE', severity: 'CRITICAL' } });
        await api(3, path + '/resume', 'POST', { inspection: 'Manual conditions checked', disposition: 'Continue from pickup' }, 409);
        await tx.alert.update({ where: { id: safety.id }, data: { status: 'RESOLVED' } });
        await api(3, path + '/resume', 'POST', { inspection: 'Manual conditions checked', disposition: 'Continue from pickup' });
        assert.equal((await tx.delivery.findUniqueOrThrow({ where: { id: job.id } })).status, 'PICKED_UP');
        assert.equal((await tx.riskRule.findUniqueOrThrow({ where: { id: picked.rule_id! } })).version, 'MANUAL-DEMO-1');
        if (pages.length) {
          await pages[2]!.getByRole('button', { name: 'Start transit', exact: true }).click();
          await pages[2]!.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
        } else await api(2, path + '/transit', 'POST', {});
        await assertProgress('In Transit');
        const confirmation = { manualSafetyConfirmed: true, inspection: 'Recipient manually inspected food and packaging' };
        await api(2, path + '/receipt-code', 'POST', confirmation, 403);
        await api(0, path + '/receipt-code', 'POST', confirmation, 403);
        await api(3, path + '/receipt-code', 'POST', confirmation, 403);
        await api(4, path + '/receipt-code', 'POST', confirmation, 403);
        if (pages.length) {
          const page = pages[1]!;
          await page.getByLabel('Recipient food safety inspection', { exact: true }).fill(confirmation.inspection);
          await page.getByLabel('I received and manually inspected the food and packaging', { exact: true }).check();
          await page.getByRole('button', { name: 'Generate delivery OTP', exact: true }).click();
          await page.getByLabel('Recipient delivery OTP', { exact: true }).waitFor();
          otp = (await page.getByLabel('Recipient delivery OTP', { exact: true }).innerText()).trim();
          for (const index of [0, 2, 3]) assert.equal(await pages[index]!.getByLabel('Recipient delivery OTP', { exact: true }).count(), 0);
        } else otp = (await api(1, path + '/receipt-code', 'POST', confirmation, 202)).demoCode;
        assert.match(otp, /^\d{4}$/);
        const handover = { quantity: '1', unit: 'KG', inspection: 'Supervised manual food and packaging inspection', otp, manualSafetyConfirmed: true };
        await api(1, path + '/demo-receipt', 'POST', handover, 403);
        await api(2, path + '/demo-receipt', 'POST', { ...handover, otp: otp === '0000' ? '1111' : '0000' }, 400);
        if (pages.length) {
          const page = pages[2]!;
          await page.getByLabel('Delivery OTP', { exact: true }).fill(otp);
          await page.getByLabel('Handover inspection', { exact: true }).fill(handover.inspection);
          assert.equal(await page.getByRole('button', { name: 'Verify OTP and mark delivered', exact: true }).isDisabled(), true);
          await page.getByLabel('I handed over the food and completed manual food safety checks', { exact: true }).check();
          await page.getByRole('button', { name: 'Verify OTP and mark delivered', exact: true }).click();
        } else await api(2, path + '/demo-receipt', 'POST', handover);
        await assertProgress('Delivered');
        // A GPS read queued before completion can finish after handover. The
        // backend must revoke terminal GPS access rather than disclose a point.
        assert.deepEqual(browserErrors.filter(error => !error.includes('/route') && !(error.startsWith('HTTP 409 ') && error.endsWith('/location'))), []);
        for (const index of [0, 1, 2, 3]) {
          const result = await api(index, path);
          assert.equal(result.status, 'DELIVERED');
          assert.ok(result.progress.steps.every((step: { state: string }) => step.state === 'completed'));
          assert.equal(result.progress.events.some((event: { state: string }) => event.state === 'RESUMED'), true);
          assert.equal(result.quality, null); assert.equal(result.latestCaptureAt, null);
          assert.equal(result.pickupLat, undefined);
          const timeline = result.timeline.map((event: { to_state: string }) => event.to_state);
          for (const state of ['ASSIGNED', 'HEADING_TO_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) assert.ok(timeline.includes(state), state);
        }
        await api(0, path + '/location', 'GET', undefined, 409);
        await new Promise<void>((resolve, reject) => {
          const deadline = Date.now() + 15000;
          const timer = setInterval(() => {
            const delivered = seen.slice(0, 4).every(events => events.some(e => e.status === 'DELIVERED') && events.some(e => e.event === 'location-updated'));
            if (delivered || Date.now() > deadline) { clearInterval(timer); if (delivered) resolve(); else reject(new Error('Socket updates did not reach all four roles')); }
          }, 100);
        });
        assert.equal(seen[4]!.length, 0);
        assert.equal(await tx.sensorReading.count({ where: { assignment: { delivery_id: job.id } } }), 0);
        assert.equal((await tx.capacity.findUniqueOrThrow({ where: { orphanage_id_unit: { orphanage_id: recipient!.id, unit: 'KG' } } })).reserved.toString(), '1');
        assert.equal((await tx.donation.findUniqueOrThrow({ where: { id: food } })).status, 'DISTRIBUTED');
        verified = true;
      } finally {
        await browser?.close();
        sockets.forEach(socket => socket.disconnect());
        await stop();
        restore.reverse().forEach(work => work());
      }
      throw rollback;
    }, { timeout: 850000, maxWait: 30000 });
  } catch (error) { if (error !== rollback) { await disconnectDatabase(); throw error; } }
  finally { receiptMail.send = previousMail; db.$transaction = original; }
  try {
    assert.equal(verified, true);
    assert.equal(await db.delivery.count({ where: { id: fixtureId } }), 0, 'Fixture must roll back');
  } finally { await disconnectDatabase(); }
});
