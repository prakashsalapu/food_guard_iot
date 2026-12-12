import { Router } from 'express';
import {
  authenticate,
  requireOperational,
  requireRole,
} from '../auth/middleware.js';
import * as c from './controller.js';
export const allocationRouter = Router();
const guards = [authenticate, requireOperational];
allocationRouter.post(
  '/donations/:id/requests',
  ...guards,
  requireRole('ORPHANAGE'),
  c.reserve,
);
allocationRouter.get(
  '/donations/:id/requests',
  ...guards,
  requireRole('DONOR'),
  c.list,
);
allocationRouter.get(
  '/requests',
  ...guards,
  requireRole('DONOR', 'ORPHANAGE'),
  c.list,
);
allocationRouter.get(
  '/requests/:id',
  ...guards,
  requireRole('DONOR', 'ORPHANAGE'),
  c.request,
);
allocationRouter.post(
  '/requests/:id/accept',
  ...guards,
  requireRole('ORPHANAGE'),
  c.accept,
);
allocationRouter.post(
  '/deliveries/:id/cancel',
  ...guards,
  requireRole('ORPHANAGE', 'ADMIN'),
  c.cancel,
);
