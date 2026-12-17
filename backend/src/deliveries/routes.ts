import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireOperational } from '../auth/middleware.js';
import * as c from './controller.js';
import { z } from 'zod';
import { detail } from './service.js';
import { roadRoute } from '../donations/geocoding.js';
import { AuthError } from '../auth/service.js';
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
deliveryRouter.get('/deliveries/:id', ...guards, c.detail);
deliveryRouter.get('/deliveries/:id/route', ...guards, challengeLimit, async (req, res) => {
  const delivery = await detail(res.locals.principal!, z.uuid().parse(req.params.id), res.locals.requestId!);
  const points = z.object({ pickupLat: z.number(), pickupLng: z.number(), dropoffLat: z.number(), dropoffLng: z.number() }).safeParse(delivery);
  if (!points.success) throw new AuthError(403, 'FORBIDDEN', 'Precise route is unavailable for this delivery.');
  const p = points.data;
  res.json({ data: await roadRoute({ lat: p.pickupLat, lng: p.pickupLng }, { lat: p.dropoffLat, lng: p.dropoffLng }) });
});
for (const action of [
  'claim',
  'pickup',
  'reject',
  'hold',
  'release',
  'resume',
] as const)
  deliveryRouter.post(
    '/deliveries/:id/' + action,
    ...guards,
    c.command(action),
  );
deliveryRouter.post(
  '/deliveries/:id/receipt',
  ...guards,
  challengeLimit,
  c.command('receipt'),
);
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
