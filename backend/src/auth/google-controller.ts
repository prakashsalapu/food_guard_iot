import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { digest, setRefreshCookie, REFRESH_COOKIE } from './security.js';
import { AuthError, type issueSession } from './service.js';
import { recordLogin } from './account-activity.js';
import {
  completeGoogle,
  exchangeGoogle,
  flowLifetime,
  googleContext,
  onboardingSchema,
  startGoogle,
} from './google-service.js';

const cookieName = 'fg_google';
function options() {
  return {
    path: '/api/v1/auth/google',
    httpOnly: true,
    sameSite: env.COOKIE_SAME_SITE,
    secure:
      env.NODE_ENV === 'production' ||
      env.FRONTEND_ORIGIN.startsWith('https://'),
  };
}
function binding(req: Request) {
  const cookie = z
    .string()
    .regex(/^[\w-]{43}$/)
    .safeParse(req.cookies?.[cookieName]);
  const id = z.uuid().safeParse(req.get('X-Google-Flow'));
  if (!cookie.success || !id.success)
    throw new AuthError(
      403,
      'GOOGLE_BINDING_INVALID',
      'This browser could not restore the sign-in attempt. Start again.',
    );
  return { id: id.data, browser_digest: digest(cookie.data) };
}
function signedIn(
  res: Response,
  session: Awaited<ReturnType<typeof issueSession>>,
) {
  recordLogin(session.audit, 'GOOGLE');
  res.clearCookie(cookieName, options());
  setRefreshCookie(res, session.token);
  res.json({ data: { step: 'authenticated', ...session.data } });
}
export async function start(req: Request, res: Response) {
  z.strictObject({}).parse(req.body);
  const { cookie, data } = await startGoogle();
  res.cookie(cookieName, cookie, { ...options(), maxAge: flowLifetime });
  res.json({ data });
}
export async function exchange(req: Request, res: Response) {
  const { credential } = z
    .strictObject({ credential: z.string().min(1).max(16384) })
    .parse(req.body);
  const result = await exchangeGoogle(binding(req), credential, { userAgent: req.get('User-Agent'), previousToken: req.cookies?.[REFRESH_COOKIE] });
  if ('session' in result) signedIn(res, result.session);
  else {
    res.cookie(cookieName, req.cookies[cookieName], {
      ...options(),
      maxAge: flowLifetime,
    });
    res.json({ data: result });
  }
}
export async function context(req: Request, res: Response) {
  res.json({ data: await googleContext(binding(req)) });
}
export async function register(req: Request, res: Response) {
  signedIn(
    res,
    await completeGoogle(binding(req), {
      details: onboardingSchema.parse(req.body),
    }, { userAgent: req.get('User-Agent'), previousToken: req.cookies?.[REFRESH_COOKIE] }),
  );
}
export async function link(req: Request, res: Response) {
  const { password } = z
    .strictObject({ password: z.string().min(1).max(1024) })
    .parse(req.body);
  signedIn(res, await completeGoogle(binding(req), { password }, { userAgent: req.get('User-Agent'), previousToken: req.cookies?.[REFRESH_COOKIE] }));
}
