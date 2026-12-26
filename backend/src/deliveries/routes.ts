import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireOperational } from '../auth/middleware.js';
import * as c from './controller.js';
import { z } from 'zod';
import { detail, locations, arrivalStatus } from './service.js';
import { paging } from '../allocation/schemas.js';
import { roadRoute } from '../donations/geocoding.js';
import { AuthError } from '../auth/service.js';
import { workflowEvents } from '../donations/repository.js';
const routeCache = new Map<string, { expires: number; value: Promise<object> }>();
export const deliveryRouter = Router();
const guards = [authenticate, requireOperational];
const challengeLimit = rateLimit({
  windowMs: 60000,
  limit: 12,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: 'Too many receipt attempts.',
      requestId: res.locals.requestId,
    }),
});
deliveryRouter.patch('/volunteers/me/availability', ...guards, c.availability);
deliveryRouter.get('/deliveries', ...guards, c.list);
deliveryRouter.get('/deliveries/summary', ...guards, c.summary);
deliveryRouter.get('/deliveries/:id', ...guards, c.detail);
// Route refreshes must not consume the recipient's receipt-attempt budget.
const routeLimit = rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false });
deliveryRouter.get('/deliveries/:id/arrival', ...guards, async (req, res) => { res.json({ data: await arrivalStatus(res.locals.principal!, z.uuid().parse(req.params.id)) }); });
deliveryRouter.get('/deliveries/:id/route', ...guards, routeLimit, async (req, res) => {
  const language = z.enum(['en-IN', 'te-IN']).default('en-IN').parse(req.query.language);
  const delivery = await detail(res.locals.principal!, z.uuid().parse(req.params.id), res.locals.requestId!);
  const points = z.object({ pickupLat: z.number(), pickupLng: z.number(), dropoffLat: z.number(), dropoffLng: z.number() }).safeParse(delivery);
  if (!points.success) throw new AuthError(403, 'FORBIDDEN', 'Precise route is unavailable for this delivery.');
  const p = points.data;
  let origin = { lat: p.pickupLat, lng: p.pickupLng };
  let source = 'pickup';
  let locationCapturedAt: Date | undefined;
  const heading = 'progressStatus' in delivery && delivery.progressStatus === 'HEADING_TO_PICKUP';
  if ('status' in delivery && ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(String(delivery.status))) {
    const latest = await locations(res.locals.principal!, z.uuid().parse(req.params.id), paging.parse({}), true);
    if (latest.data && !Array.isArray(latest.data) && !latest.data.stale) {
      origin = { lat: latest.data.lat, lng: latest.data.lng };
      source = 'volunteer';
      locationCapturedAt = latest.data.capturedAt;
    }
  }
  const destination = heading ? { lat: p.pickupLat, lng: p.pickupLng } : { lat: p.dropoffLat, lng: p.dropoffLng };
  if (source !== 'volunteer') throw new AuthError(409, 'LOCATION_UNAVAILABLE', 'Share a current GPS location to calculate the route.');
  const key = JSON.stringify([req.params.id, 'version' in delivery ? delivery.version : null, source, destination, heading, language]);
  for (const [entry, value] of routeCache) if (value.expires <= Date.now()) routeCache.delete(entry);
  let cached = routeCache.get(key);
  if (!cached) {
    const value = roadRoute(origin, destination, language).then(route => {
      const data = { ...route, source, locationCapturedAt, destination: heading ? 'pickup' : 'dropoff', calculatedAt: new Date().toISOString() };
      workflowEvents.emit('route-updated', { deliveryId: req.params.id, version: 'version' in delivery ? delivery.version : null });
      return data;
    }).catch(error => { routeCache.delete(key); throw error; });
    cached = { expires: Date.now() + 60000, value };
    routeCache.set(key, cached);
  }
  res.json({ data: await cached.value });
});
for (const action of [
  'claim',
  'heading',
  'transit',
  'pickup',
  'reject',
  'hold',
  'release',
  'resume',
  'manual-resume',
] as const)
  deliveryRouter.post(
    '/deliveries/:id/' + action,
    ...guards,
    c.command(action),
  );
deliveryRouter.post('/deliveries/:id/volunteer-receipt', ...guards, challengeLimit, c.command('volunteer-receipt'));
deliveryRouter.post(
  '/deliveries/:id/receipt-code',
  ...guards,
  challengeLimit,
  c.issue,
);
deliveryRouter.post('/alerts/:id/resolve', ...guards, c.resolve);
deliveryRouter.get('/deliveries/:id/alerts', ...guards, c.alerts);
deliveryRouter.get('/admin/devices', ...guards, c.deviceList);
deliveryRouter.post('/admin/devices', ...guards, c.register);
deliveryRouter.get('/admin/devices/:id', ...guards, c.device);
deliveryRouter.patch('/admin/devices/:id', ...guards, c.toggle);
deliveryRouter.get('/admin/devices/:id/assignments', ...guards, c.assignments);
deliveryRouter.post('/deliveries/:id/device-assignment', ...guards, c.pair);
deliveryRouter.delete('/deliveries/:id/device-assignment', ...guards, c.unpair);
deliveryRouter.post('/deliveries/:id/location', ...guards, c.postLocation);
deliveryRouter.get('/deliveries/:id/location', ...guards, c.locations(true));
deliveryRouter.get(
  '/deliveries/:id/location/history',
  ...guards,
  c.locations(false),
);
