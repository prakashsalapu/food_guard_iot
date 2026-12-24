import './isolated-test-preload.mjs';
import { assertIsolatedBrowserServer } from './test-environment.mjs';
await assertIsolatedBrowserServer();
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS ?? '{}') as Record<string,string>;
const password = process.env.FG_TEST_PASSWORD;
if (!password || !accounts.ORPHANAGE) throw new Error('Synthetic F3 credentials missing.');
const base = 'http://localhost:5084/api/v1';
async function login() {
  const response = await fetch(base + '/auth/login', { method: 'POST', headers: { Origin: 'http://localhost:5184', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: accounts.ORPHANAGE, password }) });
  if (response.status !== 200) throw new Error(`Login returned ${response.status}`);
  return { data: (await response.json()).data as { accessToken: string; csrfToken: string }, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function inbox(token: string) {
  const response = await fetch(base + '/notifications', { headers: { Authorization: `Bearer ${token}` } });
  if (response.status !== 200) throw new Error(`Inbox returned ${response.status}`);
  return (await response.json()).data as { unread: number; items: Array<{ id: string; readAt: string | null }> };
}
const first = await login();
const before = await inbox(first.data.accessToken);
const unread = before.items.find(item => !item.readAt);
if (!unread) throw new Error('No unread synthetic notification for mark-one check.');
const marked = await fetch(base + '/notifications/' + unread.id, { method: 'PATCH', headers: { Authorization: `Bearer ${first.data.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }) });
if (marked.status !== 200) throw new Error(`Mark-one returned ${marked.status}`);
const after = await inbox(first.data.accessToken);
if (after.unread !== before.unread - 1) throw new Error('Unread count did not decrease by one.');
if (!first.cookie) throw new Error('Refresh cookie missing.');
const loggedOut = await fetch(base + '/auth/logout', { method: 'POST', headers: { Origin: 'http://localhost:5184', Cookie: first.cookie, 'X-CSRF-Token': first.data.csrfToken } });
if (loggedOut.status !== 204) throw new Error(`Logout returned ${loggedOut.status}`);
const rejected = await fetch(base + '/notifications', { headers: { Authorization: `Bearer ${first.data.accessToken}` } });
if (rejected.status !== 401) throw new Error('Revoked session still read notifications.');
const second = await login();
const restored = await inbox(second.data.accessToken);
if (restored.unread !== after.unread || !restored.items.some(item => item.id === unread.id && item.readAt)) throw new Error('Notification read state did not persist across logout and login.');
console.log(JSON.stringify({ markOne: 'passed', logoutRevocation: 401, loginPersistence: 'passed' }));
