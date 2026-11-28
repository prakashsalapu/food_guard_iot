import 'dotenv/config';
import pg from 'pg';

const runtime = process.env.DATABASE_URL;
const migration = process.env.DIRECT_URL || runtime;
if (!runtime || !migration) throw new Error('Database URL is missing.');
const identities = [runtime, migration].map((value) => {
  const url = new URL(value);
  return { host: url.hostname, database: decodeURIComponent(url.pathname.slice(1)), schema: url.searchParams.get('schema') ?? 'public' };
});
const db = new pg.Client({ connectionString: migration, connectionTimeoutMillis: 5000 });
try {
  await db.connect();
  const columns = await db.query(`SELECT c.relname AS table_name, a.attname AS column_name,
    format_type(a.atttypid,a.atttypmod) AS type, pg_get_userbyid(c.relowner) AS owner,
    pg_has_role(current_user,c.relowner,'USAGE') AS can_create_index
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    WHERE n.nspname='public' AND (c.relname,a.attname) IN
      (('profiles','service_point'),('donations','pickup_point'),('location_history','point')) ORDER BY c.relname`);
  const indexes = await db.query(`SELECT c.relname AS index_name, pg_get_indexdef(c.oid) AS definition,
    i.indisvalid AS valid, i.indisready AS ready FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_index i ON i.indexrelid=c.oid
    WHERE n.nspname='public' AND c.relname IN ('profiles_service_point_gist','donations_pickup_point_gist','location_history_point_gist') ORDER BY c.relname`);
  const server = await db.query(`SELECT current_database() AS database, current_schema() AS schema, current_user AS db_role,
    current_setting('server_version') AS server_version,
    has_schema_privilege(current_user,'public','CREATE') AS schema_create,
    (SELECT extversion FROM pg_extension WHERE extname='postgis') AS postgis_version,
    (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='postgis') AS postgis_schema`);
  console.log(JSON.stringify({ identities, server: server.rows[0], columns: columns.rows, indexes: indexes.rows }));
} catch { console.error('Spatial migration inspection failed; connection details withheld.'); process.exitCode = 1; }
finally { await db.end().catch(() => undefined); }
