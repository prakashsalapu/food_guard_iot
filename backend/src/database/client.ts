import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { env } from '../config/env.js';

let client: PrismaClient | undefined;
let pool: Pool | undefined;
let readinessQuery: Promise<boolean> | undefined;
export const databasePoolStats = () => ({ total: pool?.totalCount ?? 0, idle: pool?.idleCount ?? 0, waiting: pool?.waitingCount ?? 0 });

export function getPrisma(): PrismaClient {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
  const schema = new URL(env.DATABASE_URL).searchParams.get('schema') ?? 'public';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) throw new Error('Invalid database schema name.');
  if (client) return client;
  pool = new Pool({
    connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX,
    connectionTimeoutMillis: env.DATABASE_CONNECT_TIMEOUT_MS, idleTimeoutMillis: 30000,
    statement_timeout: 10000, options: `-c timezone=UTC -c search_path=${schema},public,extensions`,
  });
  pool.on('error', () => { console.error('Idle database connection failed. The pool will replace the connection.'); });
  const instance = new PrismaClient({
    // A cold remote connection can exceed Prisma's 2s acquisition default.
    // Use the configured connection budget without extending transaction execution.
    transactionOptions: { maxWait: env.DATABASE_CONNECT_TIMEOUT_MS },
    adapter: new PrismaPg(pool, { schema }),
    log: [{ emit: 'event', level: 'query' }],
  });
  instance.$on('query', event => {
    if (process.env.FG_PROFILE_DB === 'yes') console.log(JSON.stringify({ databaseQuery: event.query.match(/^\s*(\w+)/)?.[1], tables: [...new Set([...event.query.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:"?[a-zA-Z_][\w]*"?\.)?"?([a-zA-Z_][\w]*)/gi)].map(match => match[1]))], durationMs: event.duration }));
  });
  client = instance;
  return client;
}

export async function databaseReady(): Promise<boolean> {
  if (!env.DATABASE_URL) return false;
  // Concurrent probes share one query. Retain it until it settles even if a
  // probe times out, so repeated probes cannot pile up behind a stalled pool.
  if (!readinessQuery) {
    readinessQuery = Promise.resolve().then(async () => { await getPrisma().$queryRaw`SELECT 1`; return true; }).catch(() => false)
      .finally(() => { readinessQuery = undefined; });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([readinessQuery, new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 4000); })]); }
  finally { clearTimeout(timer); }
}

export async function disconnectDatabase(): Promise<void> {
  if (client) await client.$disconnect();
  if (pool) await pool.end();
  client = undefined;
  pool = undefined;
}
