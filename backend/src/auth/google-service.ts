import bcrypt from 'bcrypt';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import { activeGoogleFlow, createGoogleFlow, createProfile, db, lockedUser, type FlowBinding, type Tx } from './repository.js';
import { AuthError, issueSession, type SessionContext } from './service.js';
import { csrfFor, digest, newRefresh } from './security.js';
import { verifyGoogle } from './google-verifier.js';
import { registerSchema } from './schemas.js';
import { isDisposableEmail, validateEmailDomain } from './email-policy.js';

export const onboardingSchema = registerSchema.omit({
  email: true,
  password: true,
});
export const flowLifetime = 10 * 60_000;
const expired = () =>
  new AuthError(
    409,
    'GOOGLE_FLOW_EXPIRED',
    'This sign-in attempt has ended. Continue with Google again.',
  );
const conflict = () =>
  new AuthError(
    409,
    'GOOGLE_IDENTITY_CONFLICT',
    'Account details changed or another identity is already linked. Start sign-in again.',
  );
type Session = Awaited<ReturnType<typeof issueSession>>;
type Next = { step: 'link' | 'onboard'; email: string; displayName: string };
export type GoogleResult = { session: Session } | Next;

function audience() {
  if (!env.GOOGLE_CLIENT_ID)
    throw new AuthError(
      503,
      'GOOGLE_UNAVAILABLE',
      'Google sign-in is not configured.',
    );
  return env.GOOGLE_CLIENT_ID;
}
export async function startGoogle() {
  const clientId = audience();
  const cookie = newRefresh();
  const flow = await createGoogleFlow(digest(cookie), new Date(Date.now() + flowLifetime));
  return {
    cookie,
    data: {
      flowId: flow.id,
      nonce: csrfFor(flow.id, flow.browser_digest),
      clientId,
    },
  };
}

async function pending(tx: Tx, binding: FlowBinding) {
  const flow = await tx.googleFlow.findFirst({
    where: activeGoogleFlow(binding),
  });
  if (!flow?.subject || !flow.email) throw expired();
  return { ...flow, subject: flow.subject, email: flow.email };
}
async function consume(tx: Tx, binding: FlowBinding) {
  const result = await tx.googleFlow.deleteMany({
    where: activeGoogleFlow(binding),
  });
  if (result.count !== 1) throw expired();
}
function nextStep(flow: {
  email: string;
  display_name: string | null;
  link_user_id: string | null;
}): Next {
  return {
    step: flow.link_user_id ? 'link' : 'onboard',
    email: flow.email,
    displayName: flow.display_name ?? '',
  };
}
export async function googleContext(binding: FlowBinding) {
  return nextStep(await pending(db(), binding));
}
async function eligibleUser(tx: Tx, id: string) {
  const user = await lockedUser(tx, id);
  if (!user || user.approval === 'SUSPENDED')
    throw new AuthError(
      401,
      'UNAUTHENTICATED',
      'Invalid credentials or session.',
    );
  return user;
}
export async function exchangeGoogle(
  binding: FlowBinding,
  credential: string,
  context: SessionContext = {},
  android = false,
): Promise<GoogleResult> {
  const available = await db().googleFlow.findFirst({
    where: { ...activeGoogleFlow(binding), subject: null },
  });
  if (!available) throw expired();
  const identity = await verifyGoogle(
    credential,
    audience(),
    csrfFor(binding.id, binding.browser_digest),
    android ? env.GOOGLE_ANDROID_CLIENT_ID : undefined,
  );
  await validateEmailDomain(identity.email);
  const linkedIdentity = await db().providerIdentity.findUnique({ where: { provider_subject: { provider: 'GOOGLE', subject: identity.subject } }, include: { user: { select: { email: true } } } });
  if (linkedIdentity) await validateEmailDomain(linkedIdentity.user.email);
  return db().$transaction(async (tx) => {
    // Claim the nonce once, including across API workers and concurrent callbacks.
    const changed = await tx.googleFlow.updateMany({
      where: { ...activeGoogleFlow(binding), subject: null },
      data: { ...identity, expires_at: new Date(Date.now() + flowLifetime) },
    });
    if (!changed.count) throw expired();
    const linked = await tx.providerIdentity.findUnique({
      where: {
        provider_subject: { provider: 'GOOGLE', subject: identity.subject },
      },
    });
    if (linked) {
      let user = await eligibleUser(tx, linked.user_id);
      if (isDisposableEmail(user.email)) throw new AuthError(403, 'EMAIL_DISPOSABLE', 'Please use a genuine email address.');
      if (user.password_hash && user.password_policy_version < 1) throw new AuthError(403, 'PASSWORD_RESET_REQUIRED', user.role === 'ADMIN' ? 'Your password must be reset through administrator provisioning.' : 'Please reset your password before signing in.');
      if (!user.verified_at && identity.authoritative_email && user.email.toLowerCase() === identity.email.toLowerCase()) {
        user = await tx.user.update({ where: { id: user.id }, data: { verified_at: new Date() } });
      }
      await consume(tx, binding);
      return { session: await issueSession(user, tx, context) };
    }
    const existing = await tx.user.findFirst({
      where: { email: { equals: identity.email, mode: 'insensitive' } },
      select: { id: true, password_hash: true },
    });
    if (existing && !existing.password_hash) throw conflict();
    const link_user_id = existing?.id ?? null;
    if (link_user_id)
      await tx.googleFlow.update({
        where: { id: binding.id },
        data: { link_user_id },
      });
    return nextStep({ ...identity, link_user_id });
  });
}

type Completion =
  { details: z.infer<typeof onboardingSchema> } | { password: string };
export async function completeGoogle(binding: FlowBinding, input: Completion, context: SessionContext = {}) {
  try {
    return await db().$transaction(async (tx) => {
      const flow = await pending(tx, binding);
      await consume(tx, binding);
      let user;
      if ('password' in input) {
        if (!flow.link_user_id) throw conflict();
        user = await eligibleUser(tx, flow.link_user_id);
        if (
          user.email.toLowerCase() !== flow.email.toLowerCase() ||
          !user.password_hash ||
          !(await bcrypt.compare(input.password, user.password_hash))
        )
          throw new AuthError(
            401,
            'GOOGLE_LINK_DENIED',
            'Unable to link with those credentials.',
          );
        if (user.password_policy_version < 1) throw new AuthError(403, 'PASSWORD_RESET_REQUIRED', user.role === 'ADMIN' ? 'Your password must be reset through administrator provisioning.' : 'Please reset your password before signing in.');
        if (!user.verified_at && flow.authoritative_email)
          user = await tx.user.update({
            where: { id: user.id },
            data: { verified_at: new Date() },
          });
      } else {
        if (flow.link_user_id) throw conflict();
        const { role, displayName, adultContact, servicePoint, address } = input.details;
        user = await tx.user.create({
          data: {
            email: flow.email,
            role,
            approval: 'APPROVED',
            policy_accepted_at: new Date(), privacy_version: '2026-12-16', terms_version: '2026-12-16',
            verified_at: flow.authoritative_email ? new Date() : null,
          },
        });
        await createProfile(
          tx,
          user.id,
          user.role,
          displayName,
          adultContact,
          servicePoint,
          address,
        );
      }
      await tx.providerIdentity.create({
        data: {
          user_id: user.id,
          provider: 'GOOGLE',
          subject: flow.subject,
          email: flow.email,
        },
      });
      return await issueSession(user, tx, context);
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    )
      throw conflict();
    throw error;
  }
}
