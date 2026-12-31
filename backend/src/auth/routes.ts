import { Router, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import multer from 'multer';
import { imageWidth, MAX_IMAGE_BYTES } from '../donations/photos.js';
import { readProfileImageConditional, removeProfileImage, replaceProfileImage } from './profile-image.js';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { ZodError, z } from 'zod';
import { authenticate, requireOperational, requireRole } from './middleware.js';
import { signupCompletionSchema, loginSchema, profileSchema, passwordChangeSchema, email, password } from './schemas.js';
import { AuthError, changePassword, getProfile, login, logout, refresh, register, replaced, updateProfile } from './service.js';
import { operationalEligibility } from './eligibility.js';
import { approvedOrigin, clearRefreshCookie, csrfFor, csrfValid, digest, REFRESH_COOKIE, setRefreshCookie, verifyAccess } from './security.js';
import { db, lockSessionFamily } from './repository.js';
import * as google from './google-controller.js';
import { startGoogle, exchangeGoogle, completeGoogle, onboardingSchema } from './google-service.js';
import * as signup from './signup-verification.js';
import * as recovery from './password-reset.js';
import { isDisposableEmail, validateEmailDomain } from './email-policy.js';
import { consumeLoginBudget } from './login-rate-limit.js';
import { env } from '../config/env.js';
import { adminReadRouter } from '../admin/routes.js';
import { notifyAvailableFood, notifyAvailableTasks } from '../notifications/matching.js';
import { Prisma } from '../generated/prisma/client.js';
import { accountActivity, recordLogin } from './account-activity.js';

export const authRouter = Router();
export const meRouter = Router();
export const adminRouter = Router();
const wrap = (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many attempts.', requestId: res.locals.requestId }) });
const accountLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => digest(typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : `source:${ipKeyGenerator(req.ip ?? 'unknown')}`),
  handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many attempts.', requestId: res.locals.requestId }) });
// Session restoration must not exhaust the shared credential-attempt budget.
// Only validated cookies/CSRF reach this limiter; rotations retain the family key.
const refreshLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (_req, res) => res.locals.refreshContext!.familyId,
  handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many session refreshes. Please wait and try again.', requestId: res.locals.requestId }) });
const invalidRefreshLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many attempts.', requestId: res.locals.requestId }) });
const requireOrigin = (req: Request) => { if (!approvedOrigin(req)) throw new AuthError(403, 'FORBIDDEN', 'Origin is not allowed.'); };
async function cookieSession(req: Request, allowConsumed = false) {
  const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
  const session = await db().session.findUnique({ where: { refresh_digest: digest(token) }, include: { user: { select: { email: true } } } });
  if (session && isDisposableEmail(session.user.email)) throw new AuthError(403, 'EMAIL_DISPOSABLE', 'This email address cannot be used to access FoodGuard.');
  if (session?.revoked_reason === 'REPLACED') throw replaced();
  if (!session || session.revoked_at || (!allowConsumed && session.consumed_at) || session.expires_at <= new Date()) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
  return { token, session };
}
const googleLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many Google sign-in attempts.', requestId: res.locals.requestId }) });
authRouter.use('/google', googleLimiter, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  requireOrigin(req);
  next();
});
authRouter.post('/google/start', wrap(google.start));
authRouter.post('/google/credential', wrap(google.exchange));
authRouter.get('/google/context', wrap(google.context));
authRouter.post('/google/register', wrap(google.register));
authRouter.post('/google/link', limiter, wrap(google.link));
const availabilityLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many attempts.', requestId: res.locals.requestId }) });
authRouter.post('/email-availability', availabilityLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  res.set('Cache-Control', 'no-store');
  const value = z.strictObject({ email }).parse(req.body).email;
  await validateEmailDomain(value);
  // Do not disclose whether an account exists.
  res.json({ data: { available: true } });
}));
const signupCookie = 'fg_signup';
const signupCookieOptions = { httpOnly: true, secure: env.NODE_ENV === 'production' || env.FRONTEND_ORIGIN.startsWith('https://'), sameSite: env.COOKIE_SAME_SITE, path: '/api/v1/auth' } as const;
const signupLimitHandler: RequestHandler = (_req, res) => { res.status(429).json({ code: 'RATE_LIMITED', message: 'Too many attempts. Please try again later.', requestId: res.locals.requestId }); };
const signupSendLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, handler: signupLimitHandler });
const signupVerifyLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, handler: signupLimitHandler });
const resetSendLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, handler: signupLimitHandler });
const resetAccountLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: req => digest(typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : `source:${ipKeyGenerator(req.ip ?? 'unknown')}`), handler: signupLimitHandler });
const resetVerifyLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, handler: signupLimitHandler });
const resetCookie = 'fg_password_reset';
// Native clients use explicit bearer secrets, never ambient browser cookies.
// Origin/cookie rejection protects browser routes and does not identify an app.
export const nativeAuthRouter = Router();
const nativeProof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const nativeCode = z.string().regex(/^\d{6}$/);
async function acceptAccountPolicy(userId: string) {
  await db().user.updateMany({ where: { id: userId, role: { not: 'ADMIN' }, policy_accepted_at: null }, data: { policy_accepted_at: new Date(), privacy_version: '2026-12-16', terms_version: '2026-12-16' } });
}
async function validateNativeEmail(value: string) {
  if (signup.mobileMailpitEnabled() && !signup.testMailRecipientAllowed(value)) throw new AuthError(400, 'EMAIL_INVALID', 'Use a test address ending in .foodguard-test@gmail.com.');
  await validateEmailDomain(value);
}
nativeAuthRouter.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.get('Origin') || req.get('Cookie') || req.get('Sec-Fetch-Site') || !req.is('application/json') || (env.NODE_ENV === 'production' && !req.secure)) {
    return next(new AuthError(403, 'FORBIDDEN', 'Request not allowed.'));
  }
  next();
});
const nativeResult = (result: { token: string; data: { accessToken: string; user: unknown } }) => ({ accessToken: result.data.accessToken, refreshToken: result.token, user: result.data.user });
const nativeGoogleBinding = z.object({ flowId: z.uuid(), proof: nativeProof });
const googleBinding = (body: z.infer<typeof nativeGoogleBinding>) => ({ id: body.flowId, browser_digest: digest(body.proof) });
nativeAuthRouter.post('/google/start', googleLimiter, wrap(async (req, res) => {
  z.strictObject({}).parse(req.body);
  if (!env.GOOGLE_ANDROID_CLIENT_ID) throw new AuthError(503, 'GOOGLE_UNAVAILABLE', 'Google sign-in is not available yet. Please use email sign-in.');
  const result = await startGoogle();
  res.json({ data: { ...result.data, proof: result.cookie } });
}));
nativeAuthRouter.post('/google/credential', googleLimiter, wrap(async (req, res) => {
  const input = nativeGoogleBinding.extend({ credential: z.string().min(1).max(16384) }).strict().parse(req.body);
  if (!env.GOOGLE_ANDROID_CLIENT_ID) throw new AuthError(503, 'GOOGLE_UNAVAILABLE', 'Google sign-in is not available yet. Please use email sign-in.');
  const result = await exchangeGoogle(googleBinding(input), input.credential, { userAgent: req.get('User-Agent') }, true);
  if ('session' in result) { recordLogin(result.session.audit, 'GOOGLE'); res.json({ data: { step: 'authenticated', ...nativeResult(result.session) } }); }
  else res.json({ data: result });
}));
nativeAuthRouter.post('/google/link', limiter, wrap(async (req, res) => {
  const input = nativeGoogleBinding.extend({ password: z.string().min(1).max(1024) }).strict().parse(req.body);
  const session = await completeGoogle(googleBinding(input), { password: input.password }, { userAgent: req.get('User-Agent') });
  recordLogin(session.audit, 'GOOGLE'); res.json({ data: nativeResult(session) });
}));
nativeAuthRouter.post('/google/register', limiter, wrap(async (req, res) => {
  const input = nativeGoogleBinding.extend({ details: onboardingSchema }).strict().parse(req.body);
  const session = await completeGoogle(googleBinding(input), { details: input.details }, { userAgent: req.get('User-Agent') });
  recordLogin(session.audit, 'GOOGLE'); res.status(201).json({ data: nativeResult(session) });
}));
nativeAuthRouter.post('/login', limiter, accountLimiter, wrap(async (req, res) => {
  const input = loginSchema.parse(req.body);
  await validateNativeEmail(input.email);
  await consumeLoginBudget(input.email);
  const result = await login(input.email, input.password, { userAgent: req.get('User-Agent') });
  recordLogin(result.audit, 'PASSWORD');
  res.json({ data: nativeResult(result) });
}));
nativeAuthRouter.post('/signup/send', signupSendLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ email }).parse(req.body);
  await validateNativeEmail(input.email);
  res.json({ data: { proof: await signup.sendCode(input.email) } });
}));
nativeAuthRouter.post('/signup/verify', signupVerifyLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ proof: nativeProof, code: nativeCode }).parse(req.body);
  await signup.verifyCode(input.proof, input.code); res.json({ data: { verified: true } });
}));
nativeAuthRouter.post('/signup/password', signupVerifyLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ proof: nativeProof, password }).parse(req.body);
  await signup.setSignupPassword(input.proof, input.password); res.json({ data: { ready: true } });
}));
nativeAuthRouter.post('/register', limiter, accountLimiter, wrap(async (req, res) => {
  const input = signupCompletionSchema.extend({ proof: nativeProof }).parse(req.body);
  const { proof, ...details } = input;
  await validateNativeEmail(details.email);
  const result = await register(details, proof, { userAgent: req.get('User-Agent') });
  recordLogin(result.audit, 'PASSWORD'); res.status(201).json({ data: nativeResult(result) });
}));
nativeAuthRouter.post('/password-reset/send', resetSendLimiter, resetAccountLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ email }).parse(req.body); await validateNativeEmail(input.email);
  res.json({ data: { proof: await recovery.sendResetCode(input.email) } });
}));
nativeAuthRouter.post('/password-reset/verify', resetVerifyLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ proof: nativeProof, code: nativeCode }).parse(req.body);
  res.json({ data: { proof: await recovery.verifyResetCode(input.proof, input.code) } });
}));
nativeAuthRouter.post('/password-reset/complete', resetVerifyLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ proof: nativeProof, password }).parse(req.body);
  await recovery.resetPassword(input.proof, input.password); res.json({ data: { reset: true } });
}));
nativeAuthRouter.post('/account/policy-acceptance', authenticate, limiter, wrap(async (req, res) => {
  z.strictObject({ policyAccepted: z.literal(true) }).parse(req.body);
  await acceptAccountPolicy(res.locals.principal!.id); res.status(204).end();
}));
nativeAuthRouter.post('/account/email-verification/send', authenticate, signupSendLimiter, wrap(async (req, res) => {
  z.strictObject({}).parse(req.body);
  await signup.sendAccountCode(res.locals.principal!.id); res.json({ data: { sent: true } });
}));
nativeAuthRouter.post('/account/email-verification/verify', authenticate, signupVerifyLimiter, wrap(async (req, res) => {
  const { code } = z.strictObject({ code: nativeCode }).parse(req.body);
  await signup.verifyAccountCode(res.locals.principal!.id, code); res.json({ data: { verified: true } });
}));
nativeAuthRouter.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = z.strictObject({ refreshToken: nativeProof }).parse(req.body);
    const session = await db().session.findUnique({ where: { refresh_digest: digest(refreshToken) }, select: { family_id: true } });
    if (!session) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
    res.locals.refreshContext = { token: refreshToken, familyId: session.family_id }; next();
  } catch (error) {
    if (!(error instanceof AuthError) || ![401, 403].includes(error.status)) return next(error);
    await invalidRefreshLimiter(req, res, limitError => next(limitError || error));
  }
}, refreshLimiter, wrap(async (_req, res) => {
  res.json({ data: nativeResult(await refresh(res.locals.refreshContext!.token)) });
}));
nativeAuthRouter.post('/logout', limiter, wrap(async (req, res) => {
  const { refreshToken } = z.strictObject({ refreshToken: nativeProof }).parse(req.body);
  let identity: ReturnType<typeof verifyAccess>;
  try { identity = verifyAccess((req.get('Authorization') ?? '').replace(/^Bearer /, ''), { allowExpiredForLogout: true }); }
  catch { throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.'); }
  const current = await db().session.findUnique({ where: { refresh_digest: digest(refreshToken) } });
  const bearer = await db().session.findUnique({ where: { id: identity.sessionId } });
  if (!current || !bearer || current.user_id !== identity.userId || bearer.user_id !== identity.userId || current.family_id !== bearer.family_id || current.revoked_at || current.consumed_at || current.expires_at <= new Date()) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
  await logout(refreshToken); res.status(204).end();
}));
authRouter.use('/native', nativeAuthRouter);
const resetCookieOptions = { ...signupCookieOptions, path: '/api/v1/auth/password-reset' };
function resetProof(req: Request) {
  const result = z.string().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(req.cookies?.[resetCookie]);
  if (!result.success) throw new AuthError(403, 'RESET_EXPIRED', 'Password reset expired. Please start again.');
  return result.data;
}
authRouter.use('/password-reset', (req, res, next) => { res.set('Cache-Control', 'no-store'); requireOrigin(req); next(); });
authRouter.post('/password-reset/send', resetSendLimiter, resetAccountLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ email }).parse(req.body);
  await validateEmailDomain(input.email);
  const cookie = await recovery.sendResetCode(input.email);
  res.cookie(resetCookie, cookie, { ...resetCookieOptions, maxAge: 10 * 60_000 });
  res.json({ data: { sent: true } });
}));
authRouter.post('/password-reset/verify', resetVerifyLimiter, wrap(async (req, res) => {
  const { code } = z.strictObject({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const proof = await recovery.verifyResetCode(resetProof(req), code);
  res.cookie(resetCookie, proof, { ...resetCookieOptions, maxAge: 10 * 60_000 });
  res.json({ data: { verified: true } });
}));
authRouter.post('/password-reset/complete', resetVerifyLimiter, wrap(async (req, res) => {
  const input = z.strictObject({ password }).parse(req.body);
  await recovery.resetPassword(resetProof(req), input.password);
  res.clearCookie(resetCookie, resetCookieOptions);
  res.json({ data: { reset: true } });
}));
function signupProof(req: Request) {
  const parsed = z.string().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(req.cookies?.[signupCookie]);
  if (!parsed.success) throw new AuthError(403, 'VERIFICATION_REQUIRED', 'Verify your email before continuing signup.');
  return parsed.data;
}
authRouter.post('/signup/send', signupSendLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  const body = z.strictObject({ email }).parse(req.body);
  await validateEmailDomain(body.email);
  const cookie = await signup.sendCode(body.email);
  res.cookie(signupCookie, cookie, { ...signupCookieOptions, maxAge: 40 * 60_000 });
  res.json({ data: { sent: true } });
}));
authRouter.post('/signup/verify', signupVerifyLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  const { code } = z.strictObject({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  await signup.verifyCode(signupProof(req), code);
  res.json({ data: { verified: true } });
}));
authRouter.post('/signup/password', signupVerifyLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  const input = z.strictObject({ password }).parse(req.body);
  await signup.setSignupPassword(signupProof(req), input.password);
  res.json({ data: { ready: true } });
}));
authRouter.post('/register', limiter, accountLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  const input = signupCompletionSchema.parse(req.body);
  await validateEmailDomain(input.email);
  const result = await register(input, signupProof(req), { userAgent: req.get('User-Agent'), previousToken: req.cookies?.[REFRESH_COOKIE] });
  recordLogin(result.audit, 'PASSWORD');
  res.clearCookie(signupCookie, signupCookieOptions);
  setRefreshCookie(res, result.token);
  res.status(201).json({ data: result.data });
}));
authRouter.post('/login', limiter, accountLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  const input = loginSchema.parse(req.body);
  await validateEmailDomain(input.email);
  await consumeLoginBudget(input.email);
  const result = await login(input.email, input.password, { userAgent: req.get('User-Agent'), previousToken: req.cookies?.[REFRESH_COOKIE] });
  recordLogin(result.audit, 'PASSWORD');
  setRefreshCookie(res, result.token);
  res.json({ data: result.data });
}));
authRouter.get('/csrf', wrap(async (req, res) => {
  requireOrigin(req);
  let session;
  try { ({ session } = await cookieSession(req)); }
  catch (error) {
    if (error instanceof AuthError && error.code === 'SESSION_REPLACED') throw error;
    if (!(error instanceof AuthError) || error.status !== 401) throw error;
    clearRefreshCookie(res);
    res.status(204).end();
    return;
  }
  res.json({ data: { csrfToken: csrfFor(session.id, session.refresh_digest) } });
}));
authRouter.post('/refresh', async (req, res, next) => {
  try {
    requireOrigin(req);
    const { token, session } = await cookieSession(req, true);
    if (!csrfValid(req, session.id, session.refresh_digest)) throw new AuthError(403, 'FORBIDDEN', 'CSRF validation failed.');
    res.locals.refreshContext = { token, familyId: session.family_id };
    next();
  } catch (error) {
    // Dependency failures are not invalid credentials and must not exhaust
    // the client's invalid-refresh budget or be masked by a later 429.
    if (!(error instanceof AuthError) || ![401, 403].includes(error.status)) return next(error);
    await invalidRefreshLimiter(req, res, limitError => next(limitError || error));
  }
}, refreshLimiter, wrap(async (_req, res) => {
  const result = await refresh(res.locals.refreshContext!.token);
  setRefreshCookie(res, result.token);
  res.json({ data: result.data });
}));
authRouter.post('/logout', wrap(async (req, res) => {
  requireOrigin(req);
  const { token, session } = await cookieSession(req);
  let identity;
  try { identity = verifyAccess((req.get('Authorization') ?? '').replace(/^Bearer /, ''), { allowExpiredForLogout: true }); }
  catch { throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.'); }
  const requesting = await db().session.findUnique({ where: { id: identity.sessionId } });
  if (!requesting || requesting.user_id !== identity.userId || requesting.family_id !== session.family_id || requesting.user_id !== session.user_id) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
  if (!csrfValid(req, session.id, session.refresh_digest)) throw new AuthError(403, 'FORBIDDEN', 'CSRF validation failed.');
  await logout(token);
  clearRefreshCookie(res);
  res.status(204).end();
}));
meRouter.use(authenticate);
meRouter.post('/email-verification/send', signupSendLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  z.strictObject({}).parse(req.body);
  await signup.sendAccountCode(res.locals.principal!.id);
  res.json({ data: { sent: true } });
}));
meRouter.post('/email-verification/verify', signupVerifyLimiter, wrap(async (req, res) => {
  requireOrigin(req);
  const { code } = z.strictObject({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  await signup.verifyAccountCode(res.locals.principal!.id, code);
  res.json({ data: { verified: true } });
}));
meRouter.post('/policy-acceptance', wrap(async (req, res) => {
  requireOrigin(req);
  z.strictObject({ policyAccepted: z.literal(true) }).parse(req.body);
  await acceptAccountPolicy(res.locals.principal!.id);
  res.status(204).end();
}));
meRouter.get('/', wrap(async (_req, res) => {
  const principal = res.locals.principal!;
  res.json({ data: { id: principal.id, email: principal.email, role: principal.role, approval: principal.approval, verified: principal.verified, verificationRequired: !env.TEMPORARY_RELAX_EMAIL_POLICY,
    operational: operationalEligibility(principal) } });
}));
meRouter.get('/profile', wrap(async (_req, res) => { res.json({ data: await getProfile(res.locals.principal!.id) }); }));
const imageMultipart = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 }, fileFilter: (_req, file, done) => ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype) ? done(null, true) : done(new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Choose a JPEG, PNG, GIF or WebP image.')) }).single('image');
const imageUpload: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next(new AuthError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected multipart/form-data.'));
  imageMultipart(req, res, error => { if (error instanceof multer.MulterError) return next(new AuthError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'VALIDATION_ERROR', 'Image upload exceeds the allowed limits.')); next(error); });
};
meRouter.get('/profile/image', wrap(async (req, res) => { const image = await readProfileImageConditional(res.locals.principal!.id, imageWidth(req.query.width), req.get('If-None-Match')); res.set({ 'Cache-Control': 'private, no-store', 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'ETag': image.version, 'Access-Control-Expose-Headers': 'Retry-After, X-Request-Id, ETag' }); if (image.notModified) { res.status(304).end(); return; } res.send(image.buffer); }));
meRouter.post('/profile/image', limiter, imageUpload, wrap(async (req, res) => { if (!req.file) throw new AuthError(400, 'VALIDATION_ERROR', 'Choose an image.'); await replaceProfileImage(res.locals.principal!.id, req.file.buffer, req.file.mimetype); res.json({ data: await getProfile(res.locals.principal!.id) }); }));
meRouter.delete('/profile/image', limiter, wrap(async (_req, res) => { await removeProfileImage(res.locals.principal!.id); res.json({ data: await getProfile(res.locals.principal!.id) }); }));

meRouter.patch('/profile', wrap(async (req, res) => {
  const input = profileSchema.parse(req.body);
  res.json({ data: await updateProfile(res.locals.principal!.id, res.locals.principal!.role, input) });
}));
meRouter.post('/change-password', limiter, wrap(async (req, res) => {
  const input = passwordChangeSchema.parse(req.body);
  await changePassword(res.locals.principal!.id, input.currentPassword, input.newPassword);
  clearRefreshCookie(res);
  res.status(204).end();
}));
meRouter.get('/sessions', wrap(async (_req, res) => {
  const sessions = await db().session.findMany({ where: { user_id: res.locals.principal!.id, consumed_at: null, revoked_at: null, expires_at: { gt: new Date() } },
    orderBy: [{ last_seen_at: 'desc' }, { id: 'asc' }],
    select: { id: true, expires_at: true, created_at: true, last_seen_at: true, user_agent: true } });
  res.json({ data: sessions.map((s) => ({ id: s.id, current: s.id === res.locals.principal!.sessionId,
    userAgent: s.user_agent, createdAt: s.created_at?.toISOString() ?? null,
    lastActivityAt: s.last_seen_at?.toISOString() ?? null, expiresAt: s.expires_at.toISOString() })), nextCursor: null });
}));
meRouter.delete('/sessions/others', wrap(async (_req, res) => {
  const principal = res.locals.principal!;
  await db().$transaction(async tx => {
    const current = await tx.session.findUnique({ where: { id: principal.sessionId! } });
    if (!current || current.user_id !== principal.id) throw new AuthError(401, 'UNAUTHENTICATED', 'Authentication required.');
    const others = await tx.session.findMany({ where: { user_id: principal.id, family_id: { not: current.family_id }, consumed_at: null, revoked_at: null, expires_at: { gt: new Date() } }, select: { family_id: true }, orderBy: { family_id: 'asc' } });
    for (const family of new Set(others.map(session => session.family_id))) await lockSessionFamily(tx, family);
    await tx.session.updateMany({ where: { user_id: principal.id, family_id: { not: current.family_id }, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'USER_REVOCATION' } });
  });
  res.status(204).end();
}));
meRouter.delete('/sessions/:id', wrap(async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await db().$transaction(async tx => {
    const target = await tx.session.findFirst({ where: { id, user_id: res.locals.principal!.id, revoked_at: null } });
    if (!target) throw new AuthError(404, 'NOT_FOUND', 'Session not found.');
    await lockSessionFamily(tx, target.family_id);
    await tx.session.updateMany({ where: { user_id: target.user_id, family_id: target.family_id, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'USER_REVOCATION' } });
  });
  res.status(204).end();
}));
adminRouter.use(authenticate, requireOperational, requireRole('ADMIN'));
adminRouter.use(adminReadRouter);
adminRouter.get('/users/summary', wrap(async (_req, res) => {
  const rows = await db().$queryRaw<Array<{ total: number; active: number; suspended: number; newThisWeek: number }>>`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE approval = 'APPROVED')::int AS active,
      count(*) FILTER (WHERE approval = 'SUSPENDED')::int AS suspended,
      count(*) FILTER (WHERE created_at >= (date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'))::int AS "newThisWeek" FROM users`;
  res.json({ data: rows[0] });
}));
adminRouter.get('/users/last-logins', wrap(async (req, res) => {
  const { ids } = z.object({ ids: z.string().max(3699) }).parse(req.query);
  const requested = z.array(z.uuid()).min(1).max(100).parse(ids.split(','));
  const logins = await db().auditLog.groupBy({ by: ['entity_id'], where: { entity_type: 'AUTH_LOGIN', entity_id: { in: [...new Set(requested)] }, to_state: 'LOGIN', reason: { in: ['PASSWORD', 'GOOGLE'] } }, _max: { timestamp: true } });
  res.json({ data: logins.map(item => ({ userId: item.entity_id, lastLogin: item._max.timestamp })) });
}));
adminRouter.get('/users/:id/account-activity', wrap(async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { page } = z.object({ page: z.coerce.number().int().min(1).max(100000).default(1) }).parse(req.query);
  if (!await db().user.findUnique({ where: { id }, select: { id: true } })) throw new AuthError(404, 'NOT_FOUND', 'User not found.');
  res.set('Cache-Control', 'private, no-store');
  res.json({ data: await accountActivity(id, page, 20) });
}));
adminRouter.get('/users/:id/profile-image', wrap(async (req, res) => { const image = await readProfileImageConditional(z.uuid().parse(req.params.id), imageWidth(req.query.width), req.get('If-None-Match')); res.set({ 'Cache-Control': 'private, no-store', 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'ETag': image.version, 'Access-Control-Expose-Headers': 'Retry-After, X-Request-Id, ETag' }); if (image.notModified) { res.status(304).end(); return; } res.send(image.buffer); }));
adminRouter.get('/users', wrap(async (req, res) => {
  const query = z.strictObject({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().optional(), search: z.string().trim().max(160).optional(), role: z.enum(['ADMIN','DONOR','ORPHANAGE','VOLUNTEER']).optional(), approval: z.enum(['PENDING','APPROVED','SUSPENDED']).optional(), sort: z.enum(['newest','oldest']).default('newest'), includeStats: z.enum(['true','false']).default('true') }).parse(req.query);
  let cursor: { createdAt: Date; id: string } | undefined;
  if (query.cursor) {
    try {
      const parsed = z.strictObject({ createdAt: z.iso.datetime(), id: z.uuid() }).parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')));
      cursor = { createdAt: new Date(parsed.createdAt), id: parsed.id };
    } catch { throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid cursor.'); }
  }
  const direction = query.sort === 'oldest' ? 'asc' : 'desc';
  const users = await db().user.findMany({ orderBy: [{ created_at: direction }, { id: direction }], take: query.limit + 1,
    where: { ...(query.search ? { OR: [{ email: { contains: query.search, mode: 'insensitive' } }, { profile: { is: { display_name: { contains: query.search, mode: 'insensitive' } } } }] } : {}), ...(query.role ? { role: query.role } : {}), ...(query.approval ? { approval: query.approval } : {}), ...(cursor ? { AND: [{ OR: [{ created_at: direction === 'asc' ? { gt: cursor.createdAt } : { lt: cursor.createdAt } }, { created_at: cursor.createdAt, id: direction === 'asc' ? { gt: cursor.id } : { lt: cursor.id } }] }] } : {}) },
    select: { id: true, email: true, role: true, approval: true, verified_at: true, created_at: true, profile: { select: { display_name: true, available: true, image_url: true } } } });
  const page = users.slice(0, query.limit);
  const last = page.at(-1);
  const nextCursor = users.length > query.limit && last ? Buffer.from(JSON.stringify({ createdAt: last.created_at.toISOString(), id: last.id })).toString('base64url') : null;
  if (query.includeStats === 'false') {
    res.json({ data: page.map(u => ({ id: u.id, email: u.email, role: u.role, approval: u.approval, verified: !!u.verified_at, createdAt: u.created_at.toISOString(), displayName: u.profile?.display_name ?? null, hasImage: !!u.profile?.image_url, available: u.profile?.available ?? false })), nextCursor });
    return;
  }
  // Counts cover all accounts, independent of the current list filters. The
  // calendar week starts on Monday in India, matching the admin display zone.
  const [summaryResult, loginResult] = await Promise.allSettled([
    db().$queryRaw<Array<{ total: number; active: number; suspended: number; newThisWeek: number }>>`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE approval = 'APPROVED')::int AS active,
        count(*) FILTER (WHERE approval = 'SUSPENDED')::int AS suspended,
        count(*) FILTER (WHERE created_at >= (date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'))::int AS "newThisWeek"
      FROM users`,
    page.length ? db().auditLog.groupBy({ by: ['entity_id'], where: { entity_type: 'AUTH_LOGIN', entity_id: { in: page.map(user => user.id) }, to_state: 'LOGIN', reason: { in: ['PASSWORD', 'GOOGLE'] } }, _max: { timestamp: true } }) : Promise.resolve([]),
  ]);
  if (summaryResult.status === 'rejected') console.error('Administrator user summary unavailable.');
  if (loginResult.status === 'rejected') console.error('Administrator last-login lookup unavailable.');
  const lastLogins = new Map((loginResult.status === 'fulfilled' ? loginResult.value : []).map(entry => [entry.entity_id, entry._max.timestamp]));
  res.json({ data: page.map((u) => ({ id: u.id, email: u.email, role: u.role, approval: u.approval, verified: !!u.verified_at, createdAt: u.created_at.toISOString(), displayName: u.profile?.display_name ?? null, hasImage: !!u.profile?.image_url, available: u.profile?.available ?? false, lastLogin: lastLogins.get(u.id)?.toISOString() ?? null })), nextCursor, summary: summaryResult.status === 'fulfilled' ? summaryResult.value[0] ?? null : null, lastLoginAvailable: loginResult.status === 'fulfilled' });
}));
adminRouter.get('/users/:id', wrap(async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const user = await db().user.findUnique({ where: { id }, select: { id: true, email: true, role: true, approval: true, verified_at: true, created_at: true, profile: { select: { display_name: true, adult_contact: true, address: true, available: true } }, audit_logs: { where: { entity_type: { not: 'AUTH_LOGIN' } }, orderBy: { timestamp: 'desc' }, take: 15, select: { id: true, entity_type: true, from_state: true, to_state: true, reason: true, timestamp: true } }, _count: { select: { donations: true, requests: true, received: true, volunteered: true } } } });
  if (!user) throw new AuthError(404, 'NOT_FOUND', 'User not found.');
  res.json({ data: { id: user.id, email: user.email, role: user.role, approval: user.approval, verified: !!user.verified_at, createdAt: user.created_at, profile: user.profile ? { displayName: user.profile.display_name, adultContact: user.profile.adult_contact, address: user.profile.address, available: user.profile.available } : null, activity: user.audit_logs, counts: user._count } });
}));
adminRouter.patch('/users/:id', wrap(async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const input = z.strictObject({ approval: z.enum(['APPROVED', 'SUSPENDED']), reason: z.string().trim().min(1).max(500) }).parse(req.body);
  if (id === res.locals.principal!.id) throw new AuthError(403, 'FORBIDDEN', 'Cannot change own approval.');
  const user = await db().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(46016742003::bigint)`;
    const before = await tx.user.findUnique({ where: { id } });
    if (!before) throw new AuthError(404, 'NOT_FOUND', 'User not found.');
    if (before.role === 'ADMIN' && input.approval === 'SUSPENDED' && before.approval !== 'SUSPENDED' && await tx.user.count({ where: { role: 'ADMIN', approval: 'APPROVED', verified_at: { not: null } } }) <= 1) throw new AuthError(409, 'STATE_CONFLICT', 'Cannot suspend the last active administrator.');
    const updated = await tx.user.update({ where: { id }, data: { approval: input.approval } });
    if (before.approval !== input.approval) {
      await tx.session.updateMany({ where: { user_id: id, revoked_at: null }, data: { revoked_at: new Date(), revoked_reason: 'APPROVAL_CHANGE' } });
      await tx.auditLog.create({ data: { actor_id: res.locals.principal!.id, entity_type: 'USER_APPROVAL', entity_id: id,
        from_state: before.approval, to_state: input.approval, reason: input.reason, request_id: res.locals.requestId! } });
      if (input.approval === 'APPROVED') {
        if (updated.role === 'ORPHANAGE') await notifyAvailableFood(tx, id);
        if (updated.role === 'VOLUNTEER') await notifyAvailableTasks(tx, id);
      }
    }
    return updated;
  });
  res.json({ data: { id: user.id, role: user.role, approval: user.approval, verified: !!user.verified_at } });
}));
export function authError(error: unknown, requestId: string | undefined) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const adapter = error.meta?.driverAdapterError;
    const cause = adapter && typeof adapter === 'object' && 'cause' in adapter ? adapter.cause : undefined;
    const originalCode = cause && typeof cause === 'object' && 'originalCode' in cause ? cause.originalCode : undefined;
    const originalMessage = cause && typeof cause === 'object' && 'originalMessage' in cause ? cause.originalMessage : undefined;
    const sessionPoolFull = error.code === 'P2039' && originalCode === 'XX000' && typeof originalMessage === 'string' && /max clients/i.test(originalMessage) && /session mode/i.test(originalMessage) && /pool_size/i.test(originalMessage);
    if (sessionPoolFull || ['P1001', 'P1002', 'P1008', 'P2024'].includes(error.code))
      return { status: 503, body: { code: 'TEMPORARILY_UNAVAILABLE', message: 'Unable to connect. Please try again.', requestId } };
  }
  if (error instanceof ZodError) {
    const details = error.issues.flatMap((issue) => {
      const field = issue.path.length ? issue.path.join('.') : 'body';
      if (issue.code === 'unrecognized_keys') return issue.keys.map((key) => ({
        field: /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) ? key : 'body', message: 'Unknown field.',
      }));
      const message = issue.code === 'invalid_type' ?
        (issue.message.includes('undefined') ? 'Required.' : `Expected ${issue.expected}.`) :
        issue.code === 'invalid_format' && 'format' in issue && issue.format === 'email' ? 'Invalid email address.' :
        issue.code === 'too_small' ? `Must be at least ${issue.minimum}.` :
        issue.code === 'too_big' ? `Must be at most ${issue.maximum}.` :
        issue.code === 'invalid_value' && field === 'role' ? 'Must be DONOR, ORPHANAGE, or VOLUNTEER.' :
        issue.code === 'custom' ? issue.message : 'Invalid value.';
      return [{ field, message }];
    });
    return { status: 400, body: { code: 'VALIDATION_ERROR', message: 'Invalid input.', requestId, details } };
  }
  if (error instanceof AuthError) return { status: error.status, body: { code: error.code, message: error.message, requestId, ...(error.field ? { details: [{ field: error.field, message: error.message }] } : {}) } };
  return null;
}
