import 'dotenv/config';
import pg from 'pg';
import { parseDatabaseEnvironment } from '../src/config/database-env.js';

const { DATABASE_URL } = parseDatabaseEnvironment(process.env);
if (!DATABASE_URL) throw new Error('DATABASE_URL is not configured.');
const db = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  await db.connect();
  const result = await db.query<{
    database: string; schema: string; postgis: boolean; btree_gist: boolean;
    metres: number; within: boolean; beyond: boolean; applied_migrations: number;
  }>(`
    SELECT current_database() AS database, current_schema() AS schema,
      EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS postgis,
      EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') AS btree_gist,
      ST_Distance(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
                  ST_SetSRID(ST_MakePoint(0,1),4326)::geography) AS metres,
      ST_DWithin(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
                 ST_SetSRID(ST_MakePoint(0,1),4326)::geography,112000) AS within,
      ST_DWithin(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
                 ST_SetSRID(ST_MakePoint(0,1),4326)::geography,110000) AS beyond,
      (SELECT count(*)::integer FROM public._prisma_migrations
       WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied_migrations`);
  const row = result.rows[0];
  if (!row || !row.postgis || !row.btree_gist || row.metres < 110000 || row.metres > 111000 || !row.within || row.beyond) {
    throw new Error('PostGIS result outside expected bounds.');
  }
  console.log(JSON.stringify(row));
} catch {
  console.error('Read-only database verification failed.');
  process.exitCode = 1;
} finally {
  await db.end().catch(() => undefined);
}
