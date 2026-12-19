import { createHash } from 'node:crypto';
import { AuthError } from './service.js';

export function passwordFormatError(value: string): string | null {
  if (value.length < 8) return 'Use at least 8 characters.';
  if (Buffer.byteLength(value, 'utf8') > 72) return 'Use at most 72 UTF-8 bytes.';
  if (!/[A-Z]/.test(value)) return 'Include an uppercase letter.';
  if (!/[a-z]/.test(value)) return 'Include a lowercase letter.';
  if (!/[0-9]/.test(value)) return 'Include a number.';
  if (!/[^A-Za-z0-9\s]/.test(value)) return 'Include a special character.';
  return null;
}

export async function passwordIsCompromised(password: string) {
  const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  let response: Response;
  try { response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, { headers: { 'Add-Padding': 'true', 'User-Agent': 'FoodGuard-password-validation' }, signal: AbortSignal.timeout(6000) }); }
  catch { throw new AuthError(503, 'PASSWORD_CHECK_UNAVAILABLE', 'Password security checking is temporarily unavailable. Please try again.'); }
  if (!response.ok) throw new AuthError(503, 'PASSWORD_CHECK_UNAVAILABLE', 'Password security checking is temporarily unavailable. Please try again.');
  let entries: string[];
  try { entries = (await response.text()).split(/\r?\n/); }
  catch { throw new AuthError(503, 'PASSWORD_CHECK_UNAVAILABLE', 'Password security checking is temporarily unavailable. Please try again.'); }
  if (!entries.some(line => /^[A-Fa-f0-9]{35}:\d+$/.test(line))) throw new AuthError(503, 'PASSWORD_CHECK_UNAVAILABLE', 'Password security checking is temporarily unavailable. Please try again.');
  return entries.some(line => { const [suffix, count] = line.split(':'); return suffix?.toUpperCase() === hash.slice(5) && Number(count) > 0; });
}

export async function validatePassword(value: string, field = 'password') {
  const format = passwordFormatError(value);
  if (format) throw new AuthError(400, 'PASSWORD_INVALID', format, field);
  if (await passwordIsCompromised(value)) throw new AuthError(400, 'PASSWORD_COMPROMISED', 'Choose a password that has not appeared in known breaches.', field);
}
