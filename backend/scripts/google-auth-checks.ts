import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { googleFixture } from '../tests/google-fixture.js';

export async function googleAuthChecks(
  base: string,
  origin: string,
  sql: Client,
  passwordEmail: string,
  password: string,
) {
  const provider = googleFixture();
  type Flow = { id: string; cookie: string; nonce: string };
  async function request(
    path: string,
    body?: object,
    flow?: Flow,
    headers: Record<string, string> = {},
  ) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        ...(flow && { Cookie: flow.cookie, 'X-Google-Flow': flow.id }),
        ...headers,
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const payload = response.status !== 204 ? await response.json() : {};
    return {
      status: response.status,
      data: payload.data,
      cookies: response.headers.getSetCookie(),
    };
  }
  async function start(): Promise<Flow> {
    const r = await request('/auth/google/start', {});
    assert.equal(r.status, 200);
    assert.match(r.cookies[0]!, /HttpOnly/i);
    return {
      id: r.data.flowId,
      cookie: r.cookies[0]!.split(';')[0]!,
      nonce: r.data.nonce,
    };
  }
  const submit = (flow: Flow, identity: Record<string, unknown> = {}) =>
    request(
      '/auth/google/credential',
      {
        credential: provider.token(flow.nonce, identity),
      },
      flow,
    );
  const details = {
    role: 'ORPHANAGE',
    displayName: 'Test organization',
    adultContact: '9000000000', policyAccepted: true,
    servicePoint: { lat: 12, lng: 77 },
  };
  try {
    assert.equal(
      (
        await request('/auth/google/start', {}, undefined, {
          Origin: 'https://other.invalid',
        })
      ).status,
      403,
    );
    const first = await start();
    const second = await start();
    assert.equal(
      (await submit({ ...first, cookie: second.cookie })).status,
      409,
    );
    assert.equal((await submit(first)).data.step, 'onboard');
    assert.equal((await submit(first)).status, 409);
    assert.equal((await submit(second)).data.step, 'onboard');
    assert.equal(
      (await request('/auth/google/context', undefined, first)).data
        .displayName,
      'Synthetic adult',
    );
    assert.equal(
      (
        await request(
          '/auth/google/register',
          { ...details, role: 'ADMIN' },
          first,
        )
      ).status,
      400,
    );
    assert.equal(
      (await request('/auth/google/register', { role: 'DONOR' }, first)).status,
      400,
    );
    assert.equal(
      (
        await sql.query(
          'SELECT count(*)::int AS count FROM users WHERE email=$1',
          ['user@example.invalid'],
        )
      ).rows[0].count,
      0,
    );
    const completions = await Promise.all(
      [first, second].map((flow) =>
        request('/auth/google/register', details, flow),
      ),
    );
    assert.deepEqual(completions.map((r) => r.status).sort(), [200, 409]);
    const account = completions.find((r) => r.status === 200)!;
    assert.equal(account.data.user.role, 'ORPHANAGE');
    assert.equal(account.data.user.approval, 'APPROVED');
    assert.equal(account.data.user.verified, true);
    const row = (
      await sql.query(
        'SELECT password_hash FROM users JOIN profiles ON users.id=profiles.user_id WHERE email=$1',
        ['user@example.invalid'],
      )
    ).rows;
    assert.equal(row.length, 1);
    assert.equal(row[0].password_hash, null);
    assert.equal((await request('/auth/login', { email: 'user@example.invalid', password })).status, 401);
    assert.equal((await request('/me/change-password', { currentPassword: password, newPassword: password }, undefined,
      { Authorization: 'Bearer ' + account.data.accessToken })).status, 409);
    assert.equal((await request('/me', undefined, undefined, { Authorization: 'Bearer ' + provider.token(first.nonce) })).status, 401);
    assert.equal(
      (
        await request('/me', undefined, undefined, {
          Authorization: 'Bearer ' + account.data.accessToken,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await request('/donations', undefined, undefined, {
          Authorization: 'Bearer ' + account.data.accessToken,
        })
      ).status,
      200,
    );
    const cookie = account.cookies
      .find((c) => c.startsWith('fg_refresh='))!
      .split(';')[0]!;
    const rotated = await request('/auth/refresh', {}, undefined, {
      Cookie: cookie,
      'X-CSRF-Token': account.data.csrfToken,
    });
    assert.equal(rotated.status, 200);
    const nextCookie = rotated.cookies[0]!.split(';')[0]!;
    assert.notEqual(nextCookie, cookie);
    assert.equal(
      (
        await request('/auth/logout', {}, undefined, {
          Cookie: nextCookie,
          'X-CSRF-Token': rotated.data.csrfToken,
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await request('/me', undefined, undefined, {
          Authorization: 'Bearer ' + rotated.data.accessToken,
        })
      ).status,
      401,
    );

    const link = await start();
    const collision = { sub: 'another-subject', email: passwordEmail };
    assert.equal((await submit(link, collision)).data.step, 'link');
    assert.equal(
      (await request('/auth/google/register', details, link)).status,
      409,
    );
    assert.equal(
      (await request('/auth/google/link', { password: 'incorrect' }, link))
        .status,
      401,
    );
    const linked = await request('/auth/google/link', { password }, link);
    assert.equal(linked.status, 200);
    assert.equal(linked.data.user.role, 'VOLUNTEER');
    assert.equal(
      (await request('/auth/google/link', { password }, link)).status,
      409,
    );
    const returning = await submit(await start(), {
      ...collision,
      email: 'changed@example.invalid',
    });
    assert.equal(returning.data.user.id, linked.data.user.id);
    assert.equal(returning.data.step, 'authenticated');
    await sql.query("UPDATE users SET approval='SUSPENDED' WHERE email=$1", [
      passwordEmail,
    ]);
    assert.equal((await submit(await start(), collision)).status, 401);
    const stale = await start();
    await sql.query('UPDATE google_auth_flows SET expires_at=$2 WHERE id=$1', [
      stale.id,
      new Date(Date.now() - 60_000),
    ]);
    assert.equal((await submit(stale)).status, 409);
  } finally {
    provider.restore();
  }
}
