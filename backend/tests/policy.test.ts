import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
process.env.JWT_SECRET = 'test-only-signing-key-with-more-than-thirty-two-characters';
const { app } = await import('../src/app.js');
const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const { signAccess } = await import('../src/auth/security.js');
const { registerSchema } = await import('../src/auth/schemas.js');
const { onboardingSchema } = await import('../src/auth/google-service.js');

test('email and Google onboarding require explicit acceptance', () => {
  const details = { role: 'DONOR', displayName: 'Adult', adultContact: '9876543210', servicePoint: { lat: 0, lng: 0 } };
  for (const schema of [onboardingSchema, registerSchema]) {
    const input = schema === registerSchema ? { ...details, email: 'test@example.invalid', password: 'Strong-Pass1!' } : details;
    assert.equal(schema.safeParse(input).success, false);
    assert.equal(schema.safeParse({ ...input, policyAccepted: false }).success, false);
    assert.equal(schema.safeParse({ ...input, policyAccepted: true }).success, true);
  }
});
test('unaccepted authenticated users can only accept, and acceptance is recorded once', async () => {
  const db = getPrisma(); const lookup = db.session.findUnique; const update = db.user.updateMany;
  const id = randomUUID(), sessionId = randomUUID(); let accepted: Date | null = null; let writes = 0;
  db.session.findUnique = (async () => ({ id: sessionId, user_id: id, last_seen_at: new Date(), expires_at: new Date(Date.now() + 60000), user: { id, email: 'test@example.com', role: 'DONOR', approval: 'APPROVED', verified_at: new Date(), policy_accepted_at: accepted } })) as unknown as typeof lookup;
  db.user.updateMany = (async (args: { data: { policy_accepted_at: Date; privacy_version: string; terms_version: string } }) => {
    assert.equal(args.data.privacy_version, '2026-12-16'); assert.equal(args.data.terms_version, '2026-12-16');
    if (!accepted) { accepted = args.data.policy_accepted_at; writes++; }
    return { count: writes };
  }) as unknown as typeof update;
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/v1`; const headers = { Authorization: `Bearer ${signAccess(id, sessionId)}`, Origin: 'http://localhost:5173', 'Content-Type': 'application/json' };
  try {
    assert.equal((await fetch(base + '/me/profile', { headers })).status, 403);
    assert.equal((await fetch(base + '/me/policy-acceptance', { method: 'POST', headers, body: JSON.stringify({ policyAccepted: false }) })).status, 400);
    for (let i = 0; i < 2; i++) assert.equal((await fetch(base + '/me/policy-acceptance', { method: 'POST', headers, body: JSON.stringify({ policyAccepted: true }) })).status, 204);
    assert.equal(writes, 1);
  } finally { db.session.findUnique = lookup; db.user.updateMany = update; await new Promise<void>(resolve => server.close(() => resolve())); await disconnectDatabase(); }
});
