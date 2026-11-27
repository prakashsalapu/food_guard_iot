import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler } from 'express';
import pino from 'pino';
import { env } from './config/env.js';
import { databaseReady } from './database/client.js';
export const logger = pino();
export const app = express();
app.use(helmet());
app.use(cors({ origin: env.FRONTEND_ORIGIN }));
app.use((req, res, next) => {
  const requestId = randomUUID(); res.locals.requestId = requestId; res.setHeader('X-Request-Id', requestId);
  const start = Date.now(); res.on('finish', () => logger.info({ requestId, method: req.method, path: req.path, status: res.statusCode, durationMs: Date.now() - start }, 'request')); next();
});
app.use(express.json());
const health = (_req: express.Request, res: express.Response) => { res.json({ data: { status: 'ok' } }); };
app.get('/api/health', health);
app.get('/health/live', health);
app.get('/health/ready', async (_req, res) => {
  const ready = await databaseReady();
  res.status(ready ? 200 : 503).json({ data: { status: ready ? 'ok' : 'unavailable' } });
});
app.use((_req, res) => { res.status(404).json({ code: 'NOT_FOUND', message: 'Route not found.', requestId: res.locals.requestId }); });
const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const malformed = error instanceof SyntaxError && 'status' in error && error.status === 400;
  logger.error({ requestId: res.locals.requestId }, 'request failed');
  res.status(malformed ? 400 : 500).json({ code: malformed ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR', message: malformed ? 'Invalid JSON.' : 'An unexpected error occurred.', requestId: res.locals.requestId });
};
app.use(errorHandler);
