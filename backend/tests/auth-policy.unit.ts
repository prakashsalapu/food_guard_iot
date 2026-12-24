import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

class TestAuthError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const dns = {
  resolveMx: async (domain: string) => {
    if (domain === 'null.example') return [{ exchange: '', priority: 0 }];
    if (domain === 'fallback.example') throw Object.assign(new Error(), { code: 'ENODATA' });
    if (domain === 'missing.example') throw Object.assign(new Error(), { code: 'ENOTFOUND' });
    if (domain === 'outage.example') throw Object.assign(new Error(), { code: 'ETIMEOUT' });
    return [{ exchange: 'mx.example', priority: 10 }];
  },
  resolve4: async () => ['192.0.2.1'],
  resolve6: async () => [],
};
const policy = { TEMPORARY_RELAX_EMAIL_POLICY: false };
mock.module('../src/config/env.js', { namedExports: { env: policy } });
mock.module('node:dns', { namedExports: { promises: dns } });
mock.module('../src/auth/service.js', { namedExports: { AuthError: TestAuthError } });
mock.module('../src/auth/repository.js', { namedExports: { db: () => ({}), lockedUser: async () => null } });
const breached = 'Password1!';
const suffix = createHash('sha1').update(breached).digest('hex').toUpperCase().slice(5);
globalThis.fetch = async input => String(input).includes('pwnedpasswords') ? new Response(`${suffix}:10\r\n${'A'.repeat(35)}:0`) : new Response('', { status: 503 });
const emails = await import('../src/auth/email-policy.js');
const passwords = await import('../src/auth/password-policy.js');

test('blocks disposable domains and validates mail routing without blocking legitimate providers', async () => {
  for (const address of ['a@mailinator.com', 'a@sub.mailinator.com', 'a@celebgp.com']) assert.equal(emails.isDisposableEmail(address), true);
  for (const address of ['a@gmail.com', 'a@outlook.com', 'a@yahoo.com', 'a@anits.edu.in', 'a@company.example']) {
    assert.equal(emails.isDisposableEmail(address), false);
    await emails.validateEmailDomain(address);
  }
  await emails.validateEmailDomain('a@fallback.example');
  await assert.rejects(emails.validateEmailDomain('a@null.example'), /valid mail domain/i);
  await assert.rejects(emails.validateEmailDomain('a@missing.example'), /valid mail domain/i);
  await assert.rejects(emails.validateEmailDomain('a@outage.example'), /temporarily unavailable/i);
});

test('enforces password composition and rejects known breached passwords', async () => {
  for (const value of ['short', 'lowercase1!', 'UPPERCASE1!', 'NoDigits!', 'NoSpecial1']) assert.ok(passwords.passwordFormatError(value));
  assert.equal(passwords.passwordFormatError('Longer-Password2!'), null);
  await assert.rejects(passwords.validatePassword(breached), /known breaches/i);
  await passwords.validatePassword('Longer-Password2!');
  globalThis.fetch = async () => new Response('', { status: 503 });
  await assert.rejects(passwords.validatePassword('Longer-Password2!'), /temporarily unavailable/i);
});

test('temporary policy accepts disposable and unroutable domains and can be restored', async () => {
  policy.TEMPORARY_RELAX_EMAIL_POLICY = true;
  assert.equal(emails.isDisposableEmail('a@mailinator.com'), false);
  await emails.validateEmailDomain('a@missing.example');
  policy.TEMPORARY_RELAX_EMAIL_POLICY = false;
  assert.equal(emails.isDisposableEmail('a@mailinator.com'), true);
  await assert.rejects(emails.validateEmailDomain('a@missing.example'), /valid mail domain/i);
});
