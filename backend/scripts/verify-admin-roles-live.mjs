/* global process, fetch, console */
import './isolated-test-preload.mjs';
import { assertIsolatedBrowserServer } from './test-environment.mjs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { getPrisma, disconnectDatabase } from '../dist/database/client.js';

await assertIsolatedBrowserServer();
const db = getPrisma();
const base = 'http://localhost:5084/api/v1';
const origin = process.env.FRONTEND_ORIGIN;
const password = randomBytes(24).toString('base64url');
const run = randomBytes(8).toString('hex');
const created = [];
const roles = ['DONOR', 'VOLUNTEER', 'ORPHANAGE'];
const request = async (path, { method = 'GET', token, body } = {}) => {
  const response = await fetch(base + path, { method, headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json().catch(() => null) };
};
try {
  assert(origin);
  for (const role of roles) {
    const email = `fg-admin-auth-${run}-${role.toLowerCase()}@example.invalid`;
    const registration = await request('/auth/register', { method: 'POST', body: { email, password, role, displayName: `Synthetic ${role}`, adultContact: 'Synthetic adult contact', servicePoint: { lat: 17.7231, lng: 83.3012 } } });
    assert.equal(registration.status, 202);
    const user = await db.user.findUnique({ where: { email }, select: { id: true } });
    assert(user, `${role} synthetic registration missing`);
    created.push({ id: user.id, email });
    await db.user.update({ where: { id: user.id }, data: { verified_at: new Date() } });
    const login = await request('/auth/login', { method: 'POST', body: { email, password } });
    assert.equal(login.status, 200);
    assert.equal(login.body?.data?.user?.role, role);
    assert.equal(login.body?.data?.user?.operational, true);
    const token = login.body.data.accessToken;
    for (const path of ['/admin/overview', '/admin/users', '/admin/donations', '/admin/requests', '/admin/deliveries', '/admin/devices']) {
      const result = await request(path, { token });
      assert.equal(result.status, 403, `${role} ${path}: ${result.status}`);
    }
    const me = await request('/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.body?.data?.operational, true);
  }
  console.log(JSON.stringify({ roles, adminRoutesDeniedPerRole: 6, participantOperational: true }));
} finally {
  for (const user of created) {
    await db.$transaction(async tx => {
      const current = await tx.user.findUnique({ where: { id: user.id }, select: { email: true } });
      assert.equal(current?.email, user.email);
      await tx.profile.delete({ where: { user_id: user.id } });
      await tx.user.delete({ where: { id: user.id } });
    });
  }
  await disconnectDatabase();
}
