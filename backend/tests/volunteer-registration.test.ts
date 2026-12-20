import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Role } from '../src/generated/prisma/enums.js';
import type { Tx } from '../src/auth/repository.js';

const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const { digest } = await import('../src/auth/security.js');
const { register, issueSession, refresh, updateProfile } = await import('../src/auth/service.js');
const { completeGoogle } = await import('../src/auth/google-service.js');

test('registration sets only new volunteers available and later session/profile operations preserve their choice', async () => {
  const db = getPrisma();
  const originalTransaction = db.$transaction;
  const originalQuery = db.$queryRaw;
  const originalSessionLookup = db.session.findUnique;
  const email = 'volunteer@example.org';
  const proof = 'test-signup-proof';
  const id = '11111111-1111-4111-8111-111111111111';
  const details = { role: 'VOLUNTEER' as const, displayName: 'Volunteer', adultContact: '9876543210', servicePoint: { lat: 17, lng: 82 }, policyAccepted: true as const };
  const verification = { email, browser_digest: digest(proof), verified_at: new Date(), password_hash: 'test-hash', expires_at: new Date(Date.now() + 60000) };
  let available = false;
  let inserts = 0;
  let user = { id, email, role: 'VOLUNTEER' as Role, approval: 'APPROVED', verified_at: new Date() as Date | null, policy_accepted_at: new Date(), password_hash: 'test-hash' as string | null, password_policy_version: 1 };
  const tx = {
    $queryRaw: async () => [],
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      assert.match(strings.join('?'), /INSERT INTO profiles\([^)]*available\)/);
      available = values.at(-1) as boolean;
      inserts++;
      return 1;
    },
    signupVerification: { findFirst: async () => verification, findUnique: async () => verification, delete: async () => verification },
    googleFlow: { findFirst: async () => ({ subject: 'google-subject', email, link_user_id: null, authoritative_email: true }), deleteMany: async () => ({ count: 1 }) },
    providerIdentity: { create: async () => ({}) },
    user: {
      create: async ({ data }: { data: { role: Role; password_hash?: string | null } }) => { user = { ...user, role: data.role, password_hash: data.password_hash ?? null }; return user; },
      findUnique: async () => user,
    },
    session: { create: async () => ({ id: '22222222-2222-4222-8222-222222222222' }), findUnique: async () => ({ revoked_reason: null }), updateMany: async () => ({ count: 1 }) },
    profile: { update: async ({ data }: { data: { available?: boolean } }) => { if (data.available !== undefined) available = data.available; } },
  };
  db.$transaction = (async (callback: (client: Tx) => unknown) => callback(tx as unknown as Tx)) as typeof db.$transaction;
  db.$queryRaw = (async () => [{ user_id: id, display_name: 'Volunteer', adult_contact: '9876543210', image_url: null, address: null, available, lat: 17, lng: 82 }]) as typeof db.$queryRaw;
  try {
    for (const role of ['VOLUNTEER', 'DONOR', 'ORPHANAGE'] as const) {
      await register({ ...details, role, email }, proof);
      assert.equal(available, role === 'VOLUNTEER', `email signup: ${role}`);
      await completeGoogle({ id: 'flow', browser_digest: 'binding' }, { details: { ...details, role } });
      assert.equal(available, role === 'VOLUNTEER', `Google signup: ${role}`);
    }
    assert.equal(inserts, 6);
    user.role = 'VOLUNTEER';
    available = false;
    await issueSession(user, tx as unknown as Tx);
    assert.equal(available, false);
    assert.equal(inserts, 6, 'issuing a session must not recreate the profile');
    db.session.findUnique = (async () => ({ id: 'session', user_id: id, family_id: 'family', user, revoked_reason: null, consumed_at: null, revoked_at: null, expires_at: new Date(Date.now() + 60000), created_at: new Date(), user_agent: null })) as unknown as typeof db.session.findUnique;
    await refresh('existing-refresh-token');
    assert.equal(available, false, 'session restoration must preserve the preference');
    assert.equal(inserts, 6);
    const profile = await updateProfile(id, 'VOLUNTEER', { displayName: 'Updated Volunteer' });
    assert.equal(profile.available, false);
    assert.equal(inserts, 6);
  } finally {
    db.$transaction = originalTransaction;
    db.$queryRaw = originalQuery;
    db.session.findUnique = originalSessionLookup;
    await disconnectDatabase();
  }
});
