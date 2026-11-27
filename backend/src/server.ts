import { app, logger } from './app.js';
import { env } from './config/env.js';
const server = app.listen(env.PORT, 'localhost', () => logger.info({ port: env.PORT }, 'server listening'));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { logger.info({ signal }, 'shutting down'); server.close((error) => { if (error) { logger.error('shutdown failed'); process.exitCode = 1; } }); });
