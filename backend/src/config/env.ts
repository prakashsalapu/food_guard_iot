import 'dotenv/config';
import { z } from 'zod';
import { parseDatabaseEnvironment } from './database-env.js';
const schema = z.object({ PORT: z.coerce.number().int().min(1).max(65535).default(5000), FRONTEND_ORIGIN: z.url().default('http://localhost:5173') });
export const env = { ...schema.parse(process.env), ...parseDatabaseEnvironment(process.env) };
