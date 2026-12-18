/* global process, fetch, console */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { getPrisma, disconnectDatabase } from '../dist/database/client.js';

const base = 'http://localhost:5001/api/v1';
const origin = process.env.FRONTEND_ORIGIN;
assert(origin && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD, 'Local admin environment is incomplete.');
const common = { Origin: origin };
const request = async (path, { method = 'GET', token, cookie, csrf, body } = {}) => {
  const response = await fetch(base + path, { method, headers: { ...common, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, data: json?.data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
};
const anonymous = await request('/admin/overview');
assert.equal(anonymous.status, 401);
const publicAdmin = await request('/auth/register', { method: 'POST', body: { email: 'unregistered-admin-check@example.invalid', password: 'not-a-real-account-password', role: 'ADMIN', displayName: 'Check', adultContact: 'Check', servicePoint: { lat: 0, lng: 0 } } });
assert.equal(publicAdmin.status, 400);
const login = await request('/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
assert.equal(login.status, 200);
assert.equal(login.data?.user?.role, 'ADMIN');
assert(login.cookie && login.data.accessToken);
const firstToken = login.data.accessToken;
let cookie = login.cookie;
const read = async (path, token = firstToken) => {
  const result = await request(path, { token });
  assert.equal(result.status, 200, `${path} returned ${result.status}`);
  return result.data;
};
const overview = await read('/admin/overview');
assert(overview.totals.users >= 1 && Array.isArray(overview.months));
const users = await request('/admin/users?limit=2', { token: firstToken });
assert.equal(users.status, 200);
const donations = await request('/admin/donations?limit=2', { token: firstToken });
const requests = await request('/admin/requests?limit=2', { token: firstToken });
const deliveries = await request('/admin/deliveries?limit=2', { token: firstToken });
for (const result of [donations, requests, deliveries]) assert.equal(result.status, 200);
if (donations.data?.[0]) await read(`/admin/donations/${donations.data[0].id}`);
if (deliveries.data?.[0]) await read(`/admin/deliveries/${deliveries.data[0].id}`);
if (users.data?.[0]) await read(`/admin/users/${users.data[0].id}`);
await read('/admin/devices?limit=2');
await read('/notifications');
const photo = await getPrisma().photo.findFirst({ where: { donations: { some: {} } }, select: { id: true } });
let photoRead = null;
if (photo) {
  const response = await fetch(base + `/photos/${photo.id}`, { headers: { ...common, Authorization: `Bearer ${firstToken}` } });
  photoRead = response.status;
  if (response.status === 200) assert(response.headers.get('content-type')?.startsWith('image/'));
}
const self = login.data.user.id;
const selfSuspend = await request(`/admin/users/${self}`, { method: 'PATCH', token: firstToken, body: { approval: 'SUSPENDED', reason: 'Authorization check only' } });
assert.equal(selfSuspend.status, 403);
const csrf = await request('/auth/csrf', { cookie });
assert.equal(csrf.status, 200);
const refresh = await request('/auth/refresh', { method: 'POST', cookie, csrf: csrf.data.csrfToken });
assert.equal(refresh.status, 200);
assert(refresh.cookie && refresh.data?.accessToken);
cookie = refresh.cookie;
const oldToken = await request('/admin/overview', { token: firstToken });
assert.equal(oldToken.status, 401);
await read('/admin/overview', refresh.data.accessToken);
const nextCsrf = await request('/auth/csrf', { cookie });
assert.equal(nextCsrf.status, 200);
const logout = await request('/auth/logout', { method: 'POST', cookie, csrf: nextCsrf.data.csrfToken });
assert.equal(logout.status, 204);
const afterLogout = await request('/admin/overview', { token: refresh.data.accessToken });
assert.equal(afterLogout.status, 401);
console.log(JSON.stringify({ adminLogin: true, publicAdminRejected: true, anonymousRejected: true, overviewUsers: overview.totals.users, donationPageRows: donations.data?.length, requestPageRows: requests.data?.length, deliveryPageRows: deliveries.data?.length, adminReads: true, photoRead, selfSuspensionRejected: true, refresh: true, oldTokenRejected: true, logout: true, loggedOutTokenRejected: true }));
await disconnectDatabase();
