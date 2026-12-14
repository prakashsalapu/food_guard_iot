import { generateKeyPairSync } from 'node:crypto';
import { mock } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';

export const testAudience = 'ui02b-test.apps.googleusercontent.com';
export function googleFixture() {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  // Replace only Google's certificate download. The official verifier still checks RSA signatures.
  const certificates = mock.method(
    OAuth2Client.prototype,
    'getFederatedSignonCertsAsync',
    async () => ({
      certs: {
        fixture: keys.publicKey
          .export({ format: 'pem', type: 'spki' })
          .toString(),
      },
      format: 'PEM',
    }),
  );
  return {
    token: (nonce: string, overrides: Record<string, unknown> = {}) =>
      jwt.sign(
        {
          iss: 'https://accounts.google.com',
          aud: testAudience,
          exp: Math.floor(Date.now() / 1000) + 300,
          email: 'user@example.invalid',
          email_verified: true,
          hd: 'example.invalid',
          name: 'Synthetic adult',
          sub: 'fixture-subject',
          nonce,
          ...overrides,
        },
        keys.privateKey,
        { algorithm: 'RS256', keyid: 'fixture' },
      ),
    restore: () => certificates.mock.restore(),
  };
}
