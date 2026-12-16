import { app, logger } from './app.js';
import { env } from './config/env.js';
import { disconnectDatabase } from './database/client.js';
import { startExpiry } from './allocation/expiry.js';
import { startRealtime } from './notifications/socket.js';
import { startProfileImageCleanup } from './auth/profile-image.js';
import { startPush } from './notifications/push.js';
const server = app.listen(env.PORT, '0.0.0.0', () =>
  logger.info({ port: env.PORT }, 'server listening')
);
const stopRealtime = startRealtime(server);
const stopPush = startPush(() => logger.error('Push dispatch failed.'));
const stopImageCleanup = env.DATABASE_URL ? startProfileImageCleanup(() => logger.error('Profile image cleanup failed.')) : async () => {};
let stopping = false;
const stopExpiry = env.DATABASE_URL ? startExpiry(() => logger.error('Donation expiry sweep failed.')) : async () => {};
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
