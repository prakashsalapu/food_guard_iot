import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');
export function protectToken(token: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update('foodguard-push:' + secret).digest(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}
export function revealToken(value: string, secret: string) {
  const bytes = Buffer.from(value, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', createHash('sha256').update('foodguard-push:' + secret).digest(), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}
export function notificationPath(kind: string, resource: string, role: string) {
  const home = role.toLowerCase();
  if (kind.startsWith('FOOD_REQUIREMENT_') && ['DONOR', 'ORPHANAGE'].includes(role)) return `/${home}/requests?requirement=${encodeURIComponent(resource)}`;
  if (kind === 'DELIVERY_AVAILABLE') return '/volunteer/tasks';
  if (kind === 'DONATION_AVAILABLE' || kind === 'DONATION_RESERVED') return `/${home}/donations/${resource}`;
  return role === 'VOLUNTEER' ? `/volunteer/history/${resource}` : `/${home}/deliveries/${resource}`;
}
