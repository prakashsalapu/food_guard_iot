import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { AuthError } from '../auth/service.js';
import { adminDb, donationSelect } from './repository.js';
import * as service from './service.js';
import { env } from '../config/env.js';

export const adminReadRouter = Router();
const wrap = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
const pageSchema = z.strictObject({ page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(160).optional() });
const listSchema = <T extends readonly string[]>(states: T) => pageSchema.extend({ status: z.enum(states).optional() });
adminReadRouter.get('/overview', wrap(async (_req, res) => { res.json({ data: await service.overview() }); }));
adminReadRouter.get('/donations', wrap(async (req, res) => { res.json(await service.donations(listSchema(['AVAILABLE','RESERVED','IN_DELIVERY','DISTRIBUTED','REJECTED','CANCELLED','EXPIRED'] as const).parse(req.query))); }));
adminReadRouter.get('/donations/:id', wrap(async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const row = await adminDb().donation.findUnique({ where: { id }, select: donationSelect });
  if (!row) throw new AuthError(404, 'NOT_FOUND', 'Donation not found.');
  const history = await adminDb().auditLog.findMany({ where: { entity_type: 'DONATION', entity_id: id }, orderBy: { timestamp: 'desc' }, take: 50, select: { id: true, from_state: true, to_state: true, reason: true, timestamp: true } });
  res.json({ data: { ...service.donationDto(row), history } });
}));
adminReadRouter.get('/requests', wrap(async (req, res) => {
  if (req.query.source === 'requirements' && env.FOOD_REQUIREMENTS_ENABLED) {
    const query = pageSchema.extend({ source: z.literal('requirements'), status: z.enum(['PENDING','ACCEPTED','IN_PROGRESS','FULFILLED','CANCELLED','EXPIRED']).optional() }).parse(req.query);
    res.json(await service.requirements(query));
    return;
  }
  res.json(await service.requests(listSchema(['ACCEPTED','CANCELLED'] as const).parse(req.query)));
}));
adminReadRouter.get('/deliveries', wrap(async (req, res) => { res.json(await service.deliveries(listSchema(['AWAITING_CLAIM','ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD','DELIVERED','REJECTED','CANCELLED','ACTIVE','CANCELLED_OR_REJECTED'] as const).parse(req.query))); }));
adminReadRouter.get('/deliveries/:id', wrap(async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const row = await adminDb().delivery.findUnique({ where: { id }, select: { id: true, status: true, pickup_at: true, completed_at: true, request: { select: { id: true, created_at: true } }, donation: { select: { id: true, category: true, description: true, pickup_address: true, use_by: true } }, orphanage: { select: { id: true, email: true, profile: { select: { display_name: true, address: true } } } }, volunteer: { select: { id: true, email: true, profile: { select: { display_name: true } } } }, assignments: { orderBy: { start_at: 'desc' }, select: { device: { select: { code: true, mode: true } }, start_at: true, end_at: true } }, alerts: { orderBy: { created_at: 'desc' }, take: 30, select: { id: true, severity: true, status: true, cause: true, created_at: true } } } });
  if (!row) throw new AuthError(404, 'NOT_FOUND', 'Delivery not found.');
  const history = await adminDb().auditLog.findMany({ where: { entity_type: 'DELIVERY', entity_id: id }, orderBy: { timestamp: 'asc' }, take: 100, select: { id: true, from_state: true, to_state: true, reason: true, timestamp: true } });
  res.json({ data: { id: row.id, status: row.status, requestId: row.request.id, createdAt: row.request.created_at, pickupAt: row.pickup_at, completedAt: row.completed_at, donation: { id: row.donation.id, category: row.donation.category, description: row.donation.description, pickupAddress: row.donation.pickup_address, useBy: row.donation.use_by }, orphanage: { id: row.orphanage.id, email: row.orphanage.email, displayName: row.orphanage.profile?.display_name ?? null, address: row.orphanage.profile?.address ?? null }, volunteer: row.volunteer ? { id: row.volunteer.id, email: row.volunteer.email, displayName: row.volunteer.profile?.display_name ?? null } : null, assignments: row.assignments, alerts: row.alerts, history } });
}));
