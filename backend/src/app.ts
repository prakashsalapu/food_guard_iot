import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { autocompleteAddress, reverseGeocode } from './donations/geocoding.js';
import { pointSchema } from './database/geography.js';
import cors from 'cors';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler } from 'express';
import pino from 'pino';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { databasePoolStats, databaseReady } from './database/client.js';
import { authRouter, meRouter, adminRouter, authError } from './auth/routes.js';
import { donationRouter, photoRouter } from './donations/routes.js';
import { allocationRouter } from './allocation/routes.js';
import { requirementRouter } from './allocation/requirements.js';
import { deliveryRouter } from './deliveries/routes.js';
import { notificationRouter } from './notifications/routes.js';
export const logger = pino();
export const app = express();
app.disable('etag');
// Render terminates TLS at one trusted reverse proxy.
if (env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: (origin, callback) => callback(null, !origin || origin === env.FRONTEND_ORIGIN), credentials: true, exposedHeaders: ['Retry-After', 'X-Request-Id'] }));
app.use((req, res, next) => {
  const requestId = randomUUID(); res.locals.requestId = requestId; res.setHeader('X-Request-Id', requestId);
  // Log the API module even when middleware rejects before Express matches a
  // route. Never log arbitrary path components or query strings.
  const module = /^\/api\/v1\/(auth|me|admin|deliveries|donations|photos|notifications|food-requirements|location)(?:\/|$)/.exec(req.path)?.[1];
  const start = Date.now(); res.on('finish', () => logger.info({ requestId, method: req.method,
    route: req.route ? `${req.baseUrl}${String(req.route.path)}` : 'unmatched', apiModule: module, status: res.statusCode,
    durationMs: Date.now() - start, ...(res.statusCode >= 500 || process.env.FG_PROFILE_DB === 'yes' ? { databasePool: databasePoolStats() } : {}) }, 'request')); next();
});
app.use(express.json());
app.use(cookieParser());
app.use('/api/v1', (_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
// Preserve methods and bodies for clients using the pre-versioned auth prefix.
app.use('/api/auth', (req, res) => { res.redirect(307, `/api/v1/auth${req.url}`); });
const locationLimit = rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false });
app.post('/api/v1/location/search', locationLimit, async (req, res, next) => {
  try { const { text } = z.strictObject({ text: z.string().trim().min(3).max(200) }).parse(req.body); res.json({ data: await autocompleteAddress(text) }); } catch (error) { next(error); }
});
app.post('/api/v1/location/reverse', locationLimit, async (req, res, next) => {
  try { res.json({ data: { address: await reverseGeocode(pointSchema.parse(req.body)) } }); } catch (error) { next(error); }
});
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/me', meRouter);
app.use('/api/v1', deliveryRouter);
app.use('/api/v1', notificationRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1', allocationRouter);
if (env.FOOD_REQUIREMENTS_ENABLED) app.use('/api/v1/food-requirements', requirementRouter);
app.use('/api/v1/donations', donationRouter);
app.use('/api/v1/photos', photoRouter);
const health = (_req: express.Request, res: express.Response) => { res.json({ data: { status: 'ok' } }); };
app.get('/api/health', health);
app.get('/health/live', health);
app.get('/health/ready', async (_req, res) => {
  const ready = await databaseReady();
  res.status(ready ? 200 : 503).json({ data: { status: ready ? 'ok' : 'unavailable' } });
});
app.use((_req, res) => { res.status(404).json({ code: 'NOT_FOUND', message: 'Route not found.', requestId: res.locals.requestId }); });
const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (process.env.FG_PROFILE_DB === 'yes' && error instanceof Error) console.error(JSON.stringify({ requestId: res.locals.requestId, errorFrames: error.stack?.split('\n').filter(line => line.trim().startsWith('at ')).slice(0, 6) }));
  const known = authError(error, res.locals.requestId);
  if (known) {
    if (known.status === 429 && !res.hasHeader('Retry-After')) res.setHeader('Retry-After','60');
    if (known.status === 401 || known.status === 403 || known.status === 429) logger.warn({ requestId: res.locals.requestId, code: known.body.code, status: known.status }, 'security decision');
    if (known.status >= 500) {
      const candidate = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      const errorCode = typeof candidate === 'string' && /^(?:P\d{4}|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)$/.test(candidate) ? candidate : undefined;
      logger.error({ requestId: res.locals.requestId, status: known.status, code: known.body.code, errorCode, errorType: error instanceof Error ? error.name : 'unknown', databasePool: databasePoolStats() }, 'request unavailable');
    }
    res.status(known.status).json(known.body); return;
  }
  const malformed = error instanceof SyntaxError && 'status' in error && error.status === 400;
  logger.error({ requestId: res.locals.requestId, errorType: error instanceof Error ? error.name : 'unknown', errorCode: typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined }, 'request failed');
  res.status(malformed ? 400 : 500).json({ code: malformed ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR', message: malformed ? 'Invalid JSON.' : 'An unexpected error occurred.', requestId: res.locals.requestId });
};
app.use(errorHandler);
