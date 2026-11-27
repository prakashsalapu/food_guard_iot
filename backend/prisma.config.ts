import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { parseDatabaseEnvironment } from './src/config/database-env.js';

const database = parseDatabaseEnvironment(process.env);
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource: {
    url: database.DIRECT_URL ?? database.DATABASE_URL ?? '',
    shadowDatabaseUrl: database.SHADOW_DATABASE_URL,
  },
});
