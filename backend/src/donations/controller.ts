import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthError } from '../auth/service.js';
import { createSchema, updateSchema, cancelSchema, listSchema } from './schemas.js';
import * as donations from './service.js';
import { imageWidth, photoService } from './photos.js';
import { keySchema } from '../allocation/schemas.js';

const id = (req: Request) => z.uuid().parse(req.params.id);
import { localTestImages } from './local-test-images.js';
import { mobileMailpitEnabled } from '../auth/signup-verification.js';
const photos = photoService(mobileMailpitEnabled() ? localTestImages() : undefined);
export const create = async (req: Request, res: Response) => {
  const key = req.get('Idempotency-Key');
  res.status(201).json({ data: await donations.createDonation(res.locals.principal!, createSchema.parse(req.body), res.locals.requestId!, key === undefined ? undefined : keySchema.parse(key)) });
};
export const list = async (req: Request, res: Response) => {
  res.json(await donations.listDonations(res.locals.principal!, listSchema.parse(req.query)));
};
export const detail = async (req: Request, res: Response) => {
  res.json({ data: await donations.getDonation(res.locals.principal!, id(req)) });
};
export const update = async (req: Request, res: Response) => {
  res.json({ data: await donations.updateDonation(res.locals.principal!, id(req), updateSchema.parse(req.body), res.locals.requestId!) });
};
export const cancel = async (req: Request, res: Response) => {
  res.json({ data: await donations.cancelDonation(res.locals.principal!, id(req), cancelSchema.parse(req.body).reason, res.locals.requestId!) });
};
export const history = async (req: Request, res: Response) => {
  const query = listSchema.omit({ status: true, category: true }).parse(req.query);
  res.json(await donations.donationHistory(res.locals.principal!, id(req), query));
};
export const summary = async (req: Request, res: Response) => {
  const { groupBy } = z.strictObject({ groupBy: z.literal('category').optional() }).parse(req.query);
  res.json({ data: await donations.donationSummary(res.locals.principal!, groupBy) });
};
export const uploadPhoto = async (req: Request, res: Response) => {
  z.strictObject({}).parse(req.body ?? {});
  if (!req.file) throw new AuthError(400, 'VALIDATION_ERROR', 'One image is required.');
  const key = req.get('Idempotency-Key');
  res.status(201).json({ data: await photos.upload(res.locals.principal!, req.file.buffer, req.file.mimetype, key === undefined ? undefined : keySchema.parse(key)) });
};
export const deletePhoto = async (req: Request, res: Response) => {
  await photos.remove(res.locals.principal!, id(req)); res.status(204).end();
};
export const readPhoto = async (req: Request, res: Response) => {
  const result = await photos.read(res.locals.principal!, id(req), imageWidth(req.query.width), req.get('If-None-Match'));
  res.set({ 'Content-Type': result.mime, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'ETag': result.version, 'Access-Control-Expose-Headers': 'Retry-After, X-Request-Id, ETag' });
  if (result.notModified) { res.status(304).end(); return; }
  res.send(result.buffer);
};
