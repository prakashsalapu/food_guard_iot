import 'dotenv/config';
import pg from 'pg';
import { parseDatabaseEnvironment } from '../src/config/database-env.js';

const { DATABASE_URL } = parseDatabaseEnvironment(process.env);
if (!DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
const db = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  await db.connect();
  const indexes = await db.query<{ indexname: string }>(`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
      AND indexname IN ('profiles_service_point_gist','donations_pickup_point_gist','location_history_point_gist')
    ORDER BY indexname`);
  const roleGuards = await db.query<{ name: string }>(`
    SELECT tgname AS name FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal
      AND c.relname IN ('users','profiles','capacities','donations','food_requests','deliveries','location_history')
      AND (tgname ILIKE '%role%' OR tgname ILIKE '%actor%') ORDER BY tgname`);
  const data = await db.query<{ users: number; donations: number; deliveries: number }>(`
    SELECT (SELECT count(*)::integer FROM users) AS users,
      (SELECT count(*)::integer FROM donations) AS donations,
      (SELECT count(*)::integer FROM deliveries) AS deliveries`);
  const policies = await db.query<{ table_name: string; policy_name: string }>(`
    SELECT tablename AS table_name, policyname AS policy_name FROM pg_policies
    WHERE schemaname='public' AND tablename IN ('capacities','food_requests','deliveries','location_history')`);
  console.log(JSON.stringify({ spatialIndexes: indexes.rows.map((row) => row.indexname),
    roleGuards: roleGuards.rows.map((row) => row.name), rolePolicies: policies.rows.length,
    counts: data.rows[0] }));
} catch {
  console.error('Read-only live schema inspection failed.');
  process.exitCode = 1;
} finally {
  await db.end().catch(() => undefined);
}
