import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { AuthError } from './service.js';
import { email } from './schemas.js';

const client = new OAuth2Client();
const claims = z.object({
  iss: z.enum(['accounts.google.com', 'https://accounts.google.com']),
  aud: z.string(),
  azp: z.string().optional(),
  exp: z.number().int(),
  nonce: z.string(),
  sub: z.string().min(1).max(255).regex(/^\S+$/),
  email,
  email_verified: z.literal(true),
  name: z.string().optional(),
  hd: z.string().min(1).optional(),
});

export async function verifyGoogle(
  credential: string,
  audience: string,
  nonce: string,
) {
  try {
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience,
    });
    const payload = claims.parse(ticket.getPayload());
    if (
      payload.aud !== audience ||
      (payload.azp !== undefined && payload.azp !== audience) ||
      payload.nonce !== nonce ||
      payload.exp <= Date.now() / 1000
    )
      throw new Error();
    return {
      subject: payload.sub,
      email: payload.email,
      display_name: payload.name?.trim().slice(0, 160) || null,
      authoritative_email:
        payload.email.endsWith('@gmail.com') || Boolean(payload.hd),
    };
  } catch (error) {
    // Library verification errors can contain the complete credential.
    if (
      error instanceof Error &&
      error.message.startsWith('Failed to retrieve verification certificates:')
    )
      throw new AuthError(
        503,
        'GOOGLE_UNAVAILABLE',
        'Google verification is temporarily unavailable. Try again.',
      );
    throw new AuthError(
      401,
      'GOOGLE_CREDENTIAL_INVALID',
      'Google sign-in could not be verified. Try again.',
    );
  }
}
