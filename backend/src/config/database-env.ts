import { z } from 'zod';

const connectionUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return ['postgres:', 'postgresql:'].includes(url.protocol) &&
      Boolean(url.hostname) && url.pathname.length > 1;
  } catch { return false; }
}, 'Invalid PostgreSQL connection URL');

const schema = z.object({
  DATABASE_URL: connectionUrl.optional(),
  DIRECT_URL: connectionUrl.optional(),
  SHADOW_DATABASE_URL: connectionUrl.optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DATABASE_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
});

export function parseDatabaseEnvironment(input: Record<string, unknown>) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    // Zod errors and driver errors may contain input: never propagate secrets.
    throw new Error('Invalid database configuration; check PostgreSQL URLs and pool settings.');
  }
  const config = parsed.data;
  if (config.SHADOW_DATABASE_URL) {
    const shadow = new URL(config.SHADOW_DATABASE_URL);
    for (const candidate of [config.DATABASE_URL, config.DIRECT_URL]) {
      if (!candidate) continue;
      const target = new URL(candidate);
      // Compare decoded database names even across pooler/direct host aliases.
      if (decodeURIComponent(target.pathname) === decodeURIComponent(shadow.pathname)) {
        throw new Error('Shadow database must have a distinct database name.');
      }
    }
  }
  return config;
}
