import { promises as dns } from 'node:dns';
import { disposableDomains } from './disposable-domains.js';
import { AuthError } from './service.js';
import { env } from '../config/env.js';

const blocked = new Set([...disposableDomains, 'mailinator.com', 'celebgp.com']);
const protectedDomains = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'anits.edu.in']);
const mailCache = new Map<string, { valid: boolean; until: number }>();
let refreshAt = 0;

async function refreshBlocklist() {
  if (Date.now() < refreshAt) return;
  refreshAt = Date.now() + 24 * 60 * 60_000;
  try {
    const response = await fetch('https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf', { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return;
    const text = await response.text();
    if (text.length > 2_000_000) return;
    const entries = text.split(/\r?\n/).map(value => value.trim().toLowerCase()).filter(value => /^[a-z0-9.-]+$/.test(value));
    if (entries.length < 10000 || !entries.includes('mailinator.com')) return;
    blocked.clear();
    for (const domain of entries) blocked.add(domain);
    blocked.add('mailinator.com'); blocked.add('celebgp.com');
  } catch { /* Keep the bundled snapshot when the upstream list is unavailable. */ }
}

export function isDisposableEmail(email: string) {
  if (env.TEMPORARY_RELAX_EMAIL_POLICY) return false;
  void refreshBlocklist();
  const domain = email.toLowerCase().split('@').at(-1) ?? '';
  if (protectedDomains.has(domain)) return false;
  const parts = domain.split('.');
  return parts.some((_, index) => blocked.has(parts.slice(index).join('.')));
}

export async function validateEmailDomain(email: string) {
  if (env.TEMPORARY_RELAX_EMAIL_POLICY) return;
  if (isDisposableEmail(email)) throw new AuthError(400, 'EMAIL_DISPOSABLE', 'Please use a genuine email address.', 'email');
  const domain = email.toLowerCase().split('@').at(-1)!;
  const cached = mailCache.get(domain);
  if (cached && cached.until > Date.now()) {
    if (!cached.valid) throw new AuthError(400, 'EMAIL_DOMAIN_INVALID', 'Enter an email address with a valid mail domain.', 'email');
    return;
  }
  let valid = false;
  try {
    const mx = await dns.resolveMx(domain);
    valid = mx.some(record => !!record.exchange && record.exchange !== '.');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENODATA') {
      const results = await Promise.allSettled([dns.resolve4(domain), dns.resolve6(domain)]);
      valid = results.some(result => result.status === 'fulfilled' && result.value.length > 0);
      if (!valid && results.some(result => result.status === 'rejected' && !['ENODATA', 'ENOTFOUND'].includes((result.reason as NodeJS.ErrnoException).code ?? ''))) throw new AuthError(503, 'EMAIL_CHECK_UNAVAILABLE', 'Email validation is temporarily unavailable. Please try again.');
    } else if (code !== 'ENOTFOUND') throw new AuthError(503, 'EMAIL_CHECK_UNAVAILABLE', 'Email validation is temporarily unavailable. Please try again.');
  }
  if (mailCache.size >= 10000) mailCache.clear();
  mailCache.set(domain, { valid, until: Date.now() + 5 * 60_000 });
  if (!valid) throw new AuthError(400, 'EMAIL_DOMAIN_INVALID', 'Enter an email address with a valid mail domain.', 'email');
}

