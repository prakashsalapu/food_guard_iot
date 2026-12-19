import type { RequestHandler } from 'express';
import { db } from './repository.js';
import { AuthError, replaced } from './service.js';
import { verifyAccess } from './security.js';
import { operationalEligibility } from './eligibility.js';
import { isDisposableEmail } from './email-policy.js';

export type Principal = { id: string; email?: string; sessionId?: string; familyId?: string; role: 'ADMIN' | 'DONOR' | 'ORPHANAGE' | 'VOLUNTEER'; approval: 'PENDING' | 'APPROVED' | 'SUSPENDED'; verified: boolean };
declare module 'express-serve-static-core' { interface Locals { principal?: Principal; requestId?: string; refreshContext?: { token: string; familyId: string } } }
export const authenticate: RequestHandler = async (req, res, next) => {
  let identity: ReturnType<typeof verifyAccess>;
  try {
    const header = req.get('Authorization');
    if (!header?.startsWith('Bearer ') || header.slice(7).includes(' ')) throw new Error('Missing bearer token');
    identity = verifyAccess(header.slice(7));
  } catch { next(new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.')); return; }
  try {
    const { userId, sessionId } = identity;
    const session = await db().session.findUnique({ where: { id: sessionId }, select: { user_id: true, family_id: true, revoked_at: true, revoked_reason: true, consumed_at: true, expires_at: true, last_seen_at: true, user: { select: { email: true, role: true, approval: true, verified_at: true, policy_accepted_at: true } } } });
    if (session?.user_id === userId && session.revoked_reason === 'REPLACED') throw replaced();
    if (!session || session.user_id !== userId || session.revoked_at || session.consumed_at || session.expires_at <= new Date() || session.user.approval === 'SUSPENDED') throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
    if (isDisposableEmail(session.user.email)) throw new AuthError(403, 'EMAIL_DISPOSABLE', 'This email address cannot be used to access FoodGuard.');
    if (session.user.role !== 'ADMIN' && !session.user.policy_accepted_at && !(req.baseUrl === '/api/v1/me' && req.path === '/policy-acceptance')) throw new AuthError(403, 'POLICY_ACCEPTANCE_REQUIRED', 'Please accept the Privacy Policy and Terms of Service.');
    const verificationRoute = req.baseUrl === '/api/v1/me' && (
      (req.method === 'GET' && req.path === '/') ||
      (req.method === 'POST' && ['/policy-acceptance', '/email-verification/send', '/email-verification/verify'].includes(req.path))
    );
    if (!session.user.verified_at && !verificationRoute) throw new AuthError(403, 'EMAIL_VERIFICATION_REQUIRED', 'Please verify your email to continue.');
    res.locals.principal = { id: userId, email: session.user.email, sessionId, familyId: session.family_id, role: session.user.role, approval: session.user.approval, verified: !!session.user.verified_at };
    // Throttle writes, retain unknown legacy activity until an authenticated use.
    if (!session.last_seen_at || +session.last_seen_at < Date.now() - 60000)
      await db().session.updateMany({ where: { id: sessionId, OR: [{ last_seen_at: null }, { last_seen_at: { lt: new Date(Date.now() - 60000) } }] }, data: { last_seen_at: new Date() } });
    next();
  } catch (error) {
    next(error instanceof AuthError ? error : new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Unable to connect. Please try again.'));
  }
};
export const requireOperational: RequestHandler = (_req, res, next) => {
  const user = res.locals.principal;
  if (!user || !operationalEligibility(user)) return next(new AuthError(403, 'FORBIDDEN', 'Account is not eligible.'));
  next();
};
export function requireRole(...roles: Principal['role'][]): RequestHandler {
  return (_req, res, next) => roles.includes(res.locals.principal?.role as Principal['role']) ? next() : next(new AuthError(403, 'FORBIDDEN', 'Access denied.'));
}
export function requireOwner(principal: Principal, ownerId: string): void {
  if (principal.role !== 'ADMIN' && principal.id !== ownerId) throw new AuthError(403, 'FORBIDDEN', 'Access denied.');
}
