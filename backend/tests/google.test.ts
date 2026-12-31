import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyGoogle } from '../src/auth/google-verifier.js';
import { googleFixture, testAudience } from './google-fixture.js';

test('official Google verifier with a local signing key and mocked certificates', async (t) => {
  const fixture = googleFixture();
  t.after(fixture.restore);
  const nonce = 'test-request-nonce';
  const verify = (credential: string) =>
    verifyGoogle(credential, testAudience, nonce);
  await t.test('native Android presenter is accepted only when explicitly configured, with the same nonce', async () => {
    const android = 'approved-android.apps.googleusercontent.com';
    const credential = fixture.token(nonce, { azp: android });
    await assert.rejects(verify(credential));
    assert.equal((await verifyGoogle(credential, testAudience, nonce, android)).subject, 'fixture-subject');
    await assert.rejects(verifyGoogle(credential, testAudience, 'wrong-nonce', android));
  });
  await t.test(
    'valid signed claims and normalized provider email',
    async () => {
      const identity = await verify(
        fixture.token(nonce, { email: 'Adult@Example.invalid' }),
      );
      assert.equal(identity.email, 'adult@example.invalid');
      assert.equal(identity.subject, 'fixture-subject');
      assert.equal(identity.authoritative_email, true);
      assert.equal(
        (await verify(fixture.token(nonce, { hd: undefined })))
          .authoritative_email,
        false,
      );
    },
  );
  for (const [label, override] of Object.entries({
    'wrong audience': { aud: 'other' },
    'wrong issuer': { iss: 'other' },
    'wrong presenter': { azp: 'other' },
    'expired even inside clock skew': {
      exp: Math.floor(Date.now() / 1000) - 1,
    },
    'unverified email': { email_verified: false },
    'missing subject': { sub: '' },
    'wrong nonce': { nonce: 'other' },
    'missing nonce': { nonce: undefined },
  }))
    await t.test(label, () =>
      assert.rejects(verify(fixture.token(nonce, override)), {
        code: 'GOOGLE_CREDENTIAL_INVALID',
      }),
    );
  await t.test('invalid signature', () => {
    const token = fixture.token(nonce);
    const segments = token.split('.');
    const signature = Buffer.from(segments[2]!, 'base64url');
    signature[0] = signature[0]! ^ 1;
    segments[2] = signature.toString('base64url');
    return assert.rejects(verify(segments.join('.')), {
      code: 'GOOGLE_CREDENTIAL_INVALID',
    });
  });
});

test('Google verification retries direct certificate retrieval after a proxy failure', async (t) => {
  const fixture = googleFixture(true);
  t.after(fixture.restore);
  const identity = await verifyGoogle(fixture.token('retry-nonce'), testAudience, 'retry-nonce');
  assert.equal(identity.subject, 'fixture-subject');
});
