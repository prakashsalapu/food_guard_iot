import { app, logger } from './app.js';
import { env } from './config/env.js';
import { disconnectDatabase } from './database/client.js';
import { startExpiry } from './allocation/expiry.js';
import { startRealtime } from './notifications/socket.js';
import { startProfileImageCleanup } from './auth/profile-image.js';
import { startPush } from './notifications/push.js';
const server = app.listen(env.PORT, env.NODE_ENV === 'test' && process.env.FG_MOBILE_TEST === '1' ? '127.0.0.1' : '0.0.0.0');
let stopRealtime: () => Promise<void> = async () => {};
let stopPush: () => Promise<void> = async () => {};
let stopImageCleanup: () => Promise<void> = async () => {};
let stopExpiry: () => Promise<void> = async () => {};
let stopping = false;
server.once('listening', () => {
  if (stopping) return;
  logger.info({ port: env.PORT }, 'server listening');
  stopRealtime = startRealtime(server);
  stopPush = startPush(() => logger.error('Push dispatch failed.'));
  stopImageCleanup = env.DATABASE_URL ? startProfileImageCleanup(() => logger.error('Profile image cleanup failed.')) : async () => {};
  stopExpiry = env.DATABASE_URL ? startExpiry(() => logger.error('Donation expiry sweep failed.')) : async () => {};
});
server.once('error', error => {
  logger.error({ err: error }, 'server failed to listen');
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  const drained = Promise.all([stopExpiry(), stopRealtime(), stopImageCleanup(), stopPush()]);
  logger.info({ signal }, 'shutting down');
  const deadline = setTimeout(() => { logger.error('shutdown timed out'); process.exit(1); }, 15000);
  deadline.unref();
  server.close((error) => {
    void drained.then(() => disconnectDatabase()).then(() => {
      clearTimeout(deadline);
      if (error) { logger.error('shutdown failed'); process.exitCode = 1; }
    }).catch(() => { logger.error('database shutdown failed'); process.exitCode = 1; });
  });
});
