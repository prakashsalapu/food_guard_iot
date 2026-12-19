import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { setTimeout } from 'node:timers';
const { Response } = globalThis;
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/test';
process.env.JWT_SECRET = 'test-only-signup-secret-at-least-thirty-two-characters';
process.env.GMAIL_SENDER = 'foodguard.iot@gmail.com';
process.env.GMAIL_CLIENT_ID = 'client';
process.env.GMAIL_CLIENT_SECRET = 'secret';
process.env.GMAIL_REFRESH_TOKEN = 'refresh';
const { getPrisma, disconnectDatabase } = await import('../src/database/client.ts');
const { sendCode, verifyCode, setSignupPassword } = await import('../src/auth/signup-verification.ts');
const { app } = await import('../src/app.ts');
const { register, login } = await import('../src/auth/service.ts');

function decodeAlternative(part) {
  const [headers, ...body] = part.trim().split('\r\n\r\n');
  const content = body.join('\r\n\r\n').trim();
  const encoding = headers.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i)?.[1].toLowerCase();
  if (encoding === 'base64') return Buffer.from(content.replace(/\s/g, ''), 'base64').toString('utf8');
  if (encoding === 'quoted-printable') return Buffer.from(content.replace(/=\r\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');
  return content;
}

test('signup, incorrect code, expiry, resend, one-time proof, login and delivery failure', async () => {
  let row = null, user = null, code = '', fail = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'fake' });
    if (String(url).includes('api.pwnedpasswords.com')) return new Response(`${'0'.repeat(35)}:0`);
    if (fail) return new Response(null, { status: 503 });
    const { raw } = JSON.parse(init.body);
    const message = Buffer.from(raw, 'base64url').toString('utf8');
    assert.match(message, /From: FoodGuard <foodguard\.iot@gmail\.com>/);
    assert.match(message, /Subject: Your FoodGuard verification code/);
    assert.match(message, /Content-Type: multipart\/alternative;/i);
    const boundary = message.match(/boundary="([^"]+)"/i)?.[1];
    assert.ok(boundary);
    const parts = message.split(`--${boundary}`).slice(1, -1);
    assert.equal(parts.length, 2);
    const plainPart = parts.find(part => /Content-Type: text\/plain;/i.test(part));
    const htmlPart = parts.find(part => /Content-Type: text\/html;/i.test(part));
    assert.ok(plainPart && htmlPart);
    const plain = decodeAlternative(plainPart);
    const html = decodeAlternative(htmlPart);
    code = plain.match(/(?:^|\n)(\d{6})(?:\r?\n|$)/)?.[1];
    assert.ok(code);
    for (const content of [plain, html]) {
      assert.ok(content.includes('Verify your email'));
      assert.ok(content.includes('Enter this code to verify your FoodGuard email address.'));
      assert.ok(content.includes('This code expires in 10 minutes.'));
      assert.ok(content.includes('If you didn’t request this code, you can safely ignore this email. Never share your verification code with anyone.'));
      assert.ok(content.includes(code));
    }
    assert.ok(html.includes(`>${code}</td>`));
    return Response.json({ id: 'fake' });
  };
  const match = where => row && (!where.email || row.email === where.email) && (!where.browser_digest || row.browser_digest === where.browser_digest) && (!where.expires_at || row.expires_at > where.expires_at.gt) && (!where.verified_at || row.verified_at) && (where.password_hash !== null || row.password_hash === null);
  const model = {
    deleteMany: async () => ({ count: 0 }),
    findUnique: async ({ where }) => match(where) ? { ...row } : null,
    findFirst: async ({ where }) => match(where) ? { ...row } : null,
    upsert: async ({ create, update }) => row = row?.email === create.email ? { ...row, ...update } : { ...create },
    update: async ({ data }) => { const attempts = typeof data.attempts === 'object' ? row.attempts + data.attempts.increment : row.attempts; row = { ...row, ...data, attempts }; return row; },
    updateMany: async ({ where, data }) => { if (!match(where)) return { count: 0 }; row = { ...row, ...data }; return { count: 1 }; },
    delete: async () => { row = null; },
  };
  const tx = { $queryRaw: async () => [], $executeRaw: async () => 1, signupVerification: model,
    user: { findFirst: async () => user, findUnique: async () => user, create: async ({ data }) => user = { id: randomUUID(), ...data } },
    session: { updateMany: async () => ({ count: 0 }), create: async ({ data }) => ({ id: randomUUID(), ...data }) } };
  const client = getPrisma();
  Object.assign(client, { $transaction: async callback => callback(tx) });
  Object.assign(client.signupVerification, model);
  Object.assign(client.user, { findFirst: tx.user.findFirst });
  const codeError = error => error.code === 'CODE_INVALID';
  const proofError = error => error.code === 'VERIFICATION_REQUIRED';
  const waitForDelivery = async () => { for (let i = 0; i < 100 && !code; i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(code); };
  try {
    let cookie = await sendCode('new@example.com');
    await waitForDelivery();
    assert.notEqual(row.code_digest, code);
    await assert.rejects(sendCode('new@example.com'), e => e.code === 'RESEND_COOLDOWN');
    await assert.rejects(verifyCode(cookie, code === '000000' ? '000001' : '000000'), codeError);
    await assert.rejects(setSignupPassword(cookie, 'Strong-Password1!'), proofError);
    await verifyCode(cookie, code);
    await assert.rejects(verifyCode(cookie, code), codeError);
    await setSignupPassword(cookie, 'Strong-Password1!');
    assert.notEqual(row.password_hash, 'Strong-Password1!');
    const details = { email: 'new@example.com', role: 'DONOR', displayName: 'Test User', adultContact: '9876543210', policyAccepted: true, servicePoint: { lat: 12, lng: 77 } };
    await assert.rejects(register(details, 'invalid'), proofError);
    const registered = await register(details, cookie);
    assert.equal(registered.data.user.verified, true);
    await assert.rejects(register(details, cookie), proofError);
    assert.equal((await login('new@example.com', 'Strong-Password1!')).data.user.id, registered.data.user.id);
    await assert.rejects(login('new@example.com', 'wrong'), e => e.code === 'UNAUTHENTICATED');
    user = null;
    code = undefined;
    cookie = await sendCode('expire@example.com');
    await waitForDelivery();
    row.expires_at = new Date(Date.now() - 1);
    await assert.rejects(verifyCode(cookie, code), codeError);
    row.sent_at = new Date(Date.now() - 61_000);
    const oldCookie = cookie;
    code = undefined;
    cookie = await sendCode('expire@example.com');
    await waitForDelivery();
    await assert.rejects(verifyCode(oldCookie, code), codeError);
    await verifyCode(cookie, code);
    code = undefined;
    cookie = await sendCode('attempts@example.com');
    await waitForDelivery();
    for (let i = 0; i < 5; i++) await assert.rejects(verifyCode(cookie, code === '000000' ? '000001' : '000000'), codeError);
    await assert.rejects(verifyCode(cookie, code), codeError);
    await sendCode('rate@example.com');
    for (let i = 0; i < 4; i++) { row.sent_at = new Date(Date.now() - 61_000); await sendCode('rate@example.com'); }
    row.sent_at = new Date(Date.now() - 61_000);
    await assert.rejects(sendCode('rate@example.com'), e => e.code === 'RATE_LIMITED');
    fail = true;
    await sendCode('fail@example.com');
    for (let i = 0; i < 100 && row.code_digest; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(row.code_digest, null);
    fail = false; user = null;
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      const base = `http://127.0.0.1:${address.port}/api/v1/auth`;
      async function post(path, body, cookie) {
        const response = await originalFetch(base + path, { method: 'POST', headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
        return { response, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
      }
      code = undefined;
      const sent = await post('/signup/send', { email: 'http@gmail.com' });
      await waitForDelivery();
      assert.equal(sent.response.status, 200); assert.ok(sent.cookie); assert.ok(!JSON.stringify(sent.body).includes(code));
      assert.equal((await post('/signup/verify', { code }, sent.cookie)).response.status, 200);
      assert.equal((await post('/signup/password', { password: 'Strong-Password1!' }, sent.cookie)).response.status, 200);
      const details = { email: 'http@gmail.com', role: 'DONOR', displayName: 'Test User', adultContact: '9876543210', policyAccepted: true, servicePoint: { lat: 12, lng: 77 } };
      assert.equal((await post('/register', details)).response.status, 403);
      assert.equal((await post('/register', details, sent.cookie)).response.status, 201);
      assert.equal((await post('/login', { email: details.email, password: 'Strong-Password1!' })).response.status, 200);
    } finally { await new Promise(resolve => server.close(resolve)); }
  } finally { globalThis.fetch = originalFetch; await disconnectDatabase(); }
});
