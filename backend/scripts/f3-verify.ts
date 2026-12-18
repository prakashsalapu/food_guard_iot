import 'dotenv/config';
import { config } from 'dotenv';
import pg from 'pg';
config({ path: '.env.f3b.local', quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS ?? '{}') as Record<string, string>;
const password = process.env.FG_TEST_PASSWORD;
const url = new URL(process.env.DATABASE_URL ?? '');
if (!password || url.hostname !== 'aws-0-ap-northeast-1.pooler.supabase.com' || !url.username.endsWith('.azpwhfvzhtzfntdenclp')) throw new Error('F3 target or credentials unavailable.');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const api = 'http://localhost:5001/api/v1';
async function login(role: string) {
  const response = await fetch(api + '/auth/login', { method: 'POST', headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: accounts[role], password }) });
  if (!response.ok) throw new Error(`${role} login returned ${response.status}`);
  return (await response.json()).data.accessToken as string;
}
async function request(token: string, path: string, method = 'GET', body?: object, key?: string) {
  const response = await fetch(api + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}
await db.connect();
try {
  const donor = await login('DONOR');
  const volunteer = await login('VOLUNTEER');
  const orphanage = await login('ORPHANAGE');
  const owners = await db.query<{ id: string; role: string }>('SELECT id,role FROM users WHERE email = ANY($1)', [Object.values(accounts)]);
  const ids = Object.fromEntries(owners.rows.map(row => [row.role, row.id])) as Record<string,string>;
  const duplicate = await db.query('SELECT owner_id,event_id,count(*) FROM notifications WHERE owner_id = ANY($1::uuid[]) GROUP BY owner_id,event_id HAVING count(*) > 1', [Object.values(ids)]);
  if (duplicate.rowCount) throw new Error('Duplicate synthetic notifications found.');
  const target = await db.query<{ id: string }>('SELECT id FROM notifications WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 1', [ids.ORPHANAGE]);
  if (!target.rows[0]) throw new Error('No orphanage notification.');
  const denied = await request(donor, `/notifications/${target.rows[0].id}`, 'PATCH', { read: true });
  if (denied.status !== 404) throw new Error(`Cross-owner notification update returned ${denied.status}`);
  for (const [role, token] of [['DONOR', donor], ['VOLUNTEER', volunteer], ['ORPHANAGE', orphanage]] as const) {
    const page = await request(token, '/notifications');
    if (page.status !== 200 || !Array.isArray(page.body.data.items)) throw new Error(`${role} inbox failed`);
    const own = await db.query<{ id: string }>('SELECT id FROM notifications WHERE owner_id=$1', [ids[role]]);
    if (page.body.data.items.some((item: { id: string }) => !own.rows.some(row => row.id === item.id))) throw new Error(`${role} inbox leaked another owner`);
  }
  const prior = await db.query<{ route: string; key: string }>('SELECT route,key FROM idempotency_keys WHERE actor_id=$1 AND route LIKE $2 AND expires_at>now() ORDER BY expires_at DESC LIMIT 1', [ids.ORPHANAGE, '/donations/%/requests']);
  let replay = 'not available';
  if (prior.rows[0]) {
    const before = await db.query<{ count: string }>('SELECT count(*)::text AS count FROM notifications WHERE owner_id = ANY($1::uuid[])', [Object.values(ids)]);
    const result = await request(orphanage, prior.rows[0].route, 'POST', {}, prior.rows[0].key);
    const after = await db.query<{ count: string }>('SELECT count(*)::text AS count FROM notifications WHERE owner_id = ANY($1::uuid[])', [Object.values(ids)]);
    if (result.status !== 201 || before.rows[0].count !== after.rows[0].count) throw new Error('Idempotent reservation replay changed notification count.');
    replay = '201, no new notifications';
  }
  const original = await db.query<{ lat: number; lng: number }>('SELECT ST_Y(service_point::geometry) AS lat, ST_X(service_point::geometry) AS lng FROM profiles WHERE user_id=$1', [ids.ORPHANAGE]);
  if (!original.rows[0]) throw new Error('Synthetic orphanage profile missing.');
  let distant = 'not run';
  await db.query('UPDATE profiles SET service_point=ST_SetSRID(ST_MakePoint(0,0),4326)::geography WHERE user_id=$1', [ids.ORPHANAGE]);
  try {
    const before = await db.query<{ count: string }>('SELECT count(*)::text AS count FROM notifications WHERE owner_id=$1', [ids.ORPHANAGE]);
    const now = Date.now();
    const published = await request(donor, '/donations', 'POST', { category: 'COOKED', description: 'F3 synthetic distant-recipient check', quantity: '4', unit: 'SERVING', preparedAt: new Date(now - 3600000).toISOString(), useBy: new Date(now + 86400000).toISOString(), allergens: ['UNKNOWN'], storageHistory: 'Synthetic refrigerated storage', pickupPoint: { lat: 12.9716, lng: 77.5946 }, pickupAddress: 'F3 synthetic pickup' });
    if (published.status !== 201) throw new Error(`Distant check publication returned ${published.status}`);
    const after = await db.query<{ count: string }>('SELECT count(*)::text AS count FROM notifications WHERE owner_id=$1', [ids.ORPHANAGE]);
    if (before.rows[0].count !== after.rows[0].count) throw new Error('Distant synthetic recipient received a notification.');
    distant = 'no notification';
  } finally {
    await db.query('UPDATE profiles SET service_point=ST_SetSRID(ST_MakePoint($2,$3),4326)::geography WHERE user_id=$1', [ids.ORPHANAGE, original.rows[0].lng, original.rows[0].lat]);
  }
  console.log(JSON.stringify({ ownerIsolation: 'passed', crossOwnerPatch: 404, duplicatePairs: 0, reservationReplay: replay, distantRecipient: distant }));
} finally { await db.end(); }
