import { app, logger } from './app.js';
import { env } from './config/env.js';
import { disconnectDatabase } from './database/client.js';
const server = app.listen(env.PORT, 'localhost', () => logger.info({ port: env.PORT }, 'server listening'));
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  const deadline = setTimeout(() => { logger.error('shutdown timed out'); process.exit(1); }, 15000);
  deadline.unref();
  server.close((error) => {
    void disconnectDatabase().then(() => {
      clearTimeout(deadline);
      if (error) { logger.error('shutdown failed'); process.exitCode = 1; }
    }).catch(() => { logger.error('database shutdown failed'); process.exitCode = 1; });
  });
});
