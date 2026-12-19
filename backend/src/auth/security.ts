import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';

export const REFRESH_COOKIE = 'fg_refresh';
export const refreshLifetimeMs = 7 * 24 * 60 * 60 * 1000;
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const newRefresh = () => randomBytes(32).toString('base64url');
const secret = () => {
  if (!env.JWT_SECRET) throw new Error('Authentication is not configured.');
  return env.JWT_SECRET;
};
export function signAccess(userId: string, sessionId: string): string {
  return jwt.sign({}, secret(), { algorithm: 'HS256', subject: userId, jwtid: sessionId,
    issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, expiresIn: '15m' });
}
export function verifyAccess(token: string, options: { allowExpiredForLogout?: boolean } = {}): { userId: string; sessionId: string } {
  const payload = jwt.verify(token, secret(), { algorithms: ['HS256'], issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, ignoreExpiration: options.allowExpiredForLogout === true });
  if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload.jti !== 'string') throw new Error('Invalid access token.');
  return { userId: payload.sub, sessionId: payload.jti };
}
export function csrfFor(sessionId: string, refreshDigest: string): string {
  return createHmac('sha256', secret()).update(`${sessionId}:${refreshDigest}`).digest('base64url');
}
export function csrfValid(req: Request, sessionId: string, refreshDigest: string): boolean {
  const supplied = req.get('X-CSRF-Token');
  if (!supplied) return false;
  const expected = Buffer.from(csrfFor(sessionId, refreshDigest));
  const actual = Buffer.from(supplied);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function approvedOrigin(req: Request): boolean {
  const origin = req.get('Origin');
  if (origin) return origin === env.FRONTEND_ORIGIN;
  if (req.method.toUpperCase() !== 'GET') return false;

  // Credentialed same-origin GETs sent through a reverse proxy may omit Origin.
  // Referer is accepted only when its parsed origin exactly matches the trusted
  // frontend origin; a missing or malformed Referer remains untrusted.
  const referer = req.get('Referer');
  if (!referer) return false;
  try {
    return new URL(referer).origin === env.FRONTEND_ORIGIN;
  } catch {
    return false;
  }
}
export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, { httpOnly: true, secure: env.NODE_ENV === 'production' || env.FRONTEND_ORIGIN.startsWith('https://'),
    sameSite: env.COOKIE_SAME_SITE, path: '/api/v1/auth', maxAge: refreshLifetimeMs });
}
export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, secure: env.NODE_ENV === 'production' || env.FRONTEND_ORIGIN.startsWith('https://'),
    sameSite: env.COOKIE_SAME_SITE, path: '/api/v1/auth' });
}
