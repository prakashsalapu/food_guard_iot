import { getPrisma, disconnectDatabase } from '../src/database/client.js';
import { env } from '../src/config/env.js';

let step = 'connection';
try {
  const db = getPrisma();
  step = 'extensions';
  const extensions = await db.$queryRaw<Array<{ extname: string }>>`
    SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'btree_gist')`;
  if (extensions.length !== 2) throw new Error('Required extensions missing');
  step = 'application schema';
  await db.$queryRaw`SELECT id FROM users LIMIT 0`;
  step = 'spatial units';
  const [geo] = await db.$queryRaw<Array<{ valid: boolean }>>`
    SELECT ST_SRID(ST_SetSRID(ST_MakePoint(77, 12), 4326)::geography::geometry) = 4326
      AND ST_Distance(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
          ST_SetSRID(ST_MakePoint(0,1),4326)::geography) BETWEEN 110000 AND 111000 AS valid`;
  if (!geo?.valid) throw new Error('Spatial check failed');
  console.log('Database connectivity, schema presence, extensions, SRID and metre units verified.');
} catch {
  console.error(env.DATABASE_URL
    ? `Database check failed at ${step}: verify connectivity, permissions and applied migrations.`
    : 'Database check blocked: DATABASE_URL is not configured.');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
