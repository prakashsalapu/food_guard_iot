import { URL } from 'node:url';

// Leave room in a shared Supabase session pool for the realtime listener and
// other clients. Explicit configuration always takes precedence.
export function localPoolLimit(environment, withFrontend) {
  if (!withFrontend || environment.DATABASE_POOL_MAX !== undefined) return environment.DATABASE_POOL_MAX;
  try {
    const url = new URL(environment.DATABASE_URL);
    if (url.hostname.endsWith('.pooler.supabase.com') && (url.port === '5432' || !url.port)) return '3';
  } catch { /* The normal configuration validation reports invalid URLs. */ }
  return undefined;
}
