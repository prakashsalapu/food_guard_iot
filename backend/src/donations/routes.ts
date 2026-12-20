import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { authenticate, requireRole, requireOperational } from '../auth/middleware.js';
import { AuthError } from '../auth/service.js';
import { MAX_IMAGE_BYTES } from './photos.js';
import * as controller from './controller.js';
import { pointSchema } from '../database/geography.js';
import { reverseGeocode, autocompleteAddress } from './geocoding.js';
import { z } from 'zod';
import * as allocation from '../allocation/controller.js';

export const donationRouter = Router();
export const photoRouter = Router();
donationRouter.use(authenticate, requireOperational);
photoRouter.use(authenticate, requireOperational);
function limiter(limit: number) {
  return rateLimit({ windowMs: 15 * 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (_req, res) => res.locals.principal!.id,
    handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many attempts.', requestId: res.locals.requestId }) });
}
const writes = limiter(100);
donationRouter.post('/address-search', requireRole('DONOR'), limiter(60), async (req, res) => {
  const { text } = z.strictObject({ text: z.string().trim().min(3).max(200) }).parse(req.body);
  res.json({ data: await autocompleteAddress(text) });
});
donationRouter.get('/', requireRole('DONOR','ORPHANAGE'), (req,res) =>
  res.locals.principal!.role === 'ORPHANAGE' ? allocation.discovery(req,res) : controller.list(req,res));
donationRouter.post('/reverse-geocode', requireRole('DONOR'), limiter(30), async (req, res) => {
  const point = pointSchema.parse(req.body);
  res.json({ data: { address: await reverseGeocode(point) } });
});
donationRouter.get('/:id', (req,res,next) =>
  res.locals.principal!.role === 'ORPHANAGE' && req.params.id !== 'summary' ? allocation.detail(req,res) : next());
donationRouter.use(requireRole('DONOR'));
donationRouter.get('/summary', controller.summary);
donationRouter.post('/', writes, controller.create);
donationRouter.get('/:id/history', controller.history);
donationRouter.get('/:id', controller.detail);
donationRouter.patch('/:id', writes, controller.update);
donationRouter.post('/:id/cancel', writes, controller.cancel);
const multipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 },
  fileFilter: (_req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) callback(new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected JPEG, PNG or WebP.'));
    else callback(null, true);
  } }).single('image');
const upload: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next(new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected multipart/form-data.'));
  multipart(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) return next(new AuthError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
      error.code === 'LIMIT_FILE_SIZE' ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR', 'Upload requires one JPEG, PNG or WebP image, at most 5 MiB.'));
    if (error && !(error instanceof AuthError)) return next(new AuthError(400, 'VALIDATION_ERROR', 'Invalid multipart upload.'));
    next(error);
  });
};
photoRouter.post('/', requireRole('DONOR'), limiter(10), upload, controller.uploadPhoto);
photoRouter.get('/:id', requireRole('DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'), controller.readPhoto);
photoRouter.delete('/:id', requireRole('DONOR'), limiter(30), controller.deletePhoto);
