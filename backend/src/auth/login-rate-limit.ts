import { db } from './repository.js';
import { digest, newRefresh } from './security.js';
import { AuthError } from './service.js';

// A database-backed account budget applies across workers and restarts.
export async function consumeLoginBudget(email: string) {
  const key = `login-attempt:${digest(email)}`;
  const now = new Date();
  const allowed = await db().$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    const previous = await tx.signupVerification.findUnique({ where: { email: key } });
    const withinWindow = previous && +now - +previous.window_start < 15 * 60_000;
    if (withinWindow && previous.attempts >= 10) return false;
    const data = { browser_digest: digest(newRefresh()), code_digest: null, expires_at: new Date(+now + 15 * 60_000), sent_at: now,
      window_start: withinWindow ? previous.window_start : now, send_count: 0, attempts: withinWindow ? previous.attempts + 1 : 1, verified_at: null, password_hash: null };
    await tx.signupVerification.upsert({ where: { email: key }, create: { email: key, ...data }, update: data });
    return true;
  });
  if (!allowed) throw new AuthError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
}
