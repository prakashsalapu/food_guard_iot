import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireOperational } from '../auth/middleware.js';
import * as c from './controller.js';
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
