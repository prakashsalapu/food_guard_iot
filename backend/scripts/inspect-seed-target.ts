import 'dotenv/config';
import pg from 'pg';
import { parseDatabaseEnvironment } from '../src/config/database-env.js';

const env = parseDatabaseEnvironment(process.env);
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is absent.');
const client = new pg.Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  const result = await client.query<{ database: string; schema: string; extension_count: number; migration_table: boolean }>(`
    SELECT current_database() AS database, current_schema() AS schema,
      (SELECT count(*)::integer FROM pg_extension WHERE extname IN ('postgis', 'btree_gist')) AS extension_count,
      to_regclass('public._prisma_migrations') IS NOT NULL AS migration_table`);
  console.log(JSON.stringify(result.rows[0]));
} catch {
  console.error('Read-only database preflight failed.');
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
