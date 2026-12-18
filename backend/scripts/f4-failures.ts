import 'dotenv/config';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

config({ path: '.env.f4.local', quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS ?? '{}') as Record<string, string>;
const password = process.env.FG_TEST_PASSWORD;
const target = new URL(process.env.DATABASE_URL ?? '');
if (process.env.NODE_ENV !== 'development' || !password || target.hostname !== 'aws-0-ap-northeast-1.pooler.supabase.com' || !target.username.endsWith('.azpwhfvzhtzfntdenclp')) throw new Error('F4 development target or fixture unavailable.');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const api = 'http://localhost:5001/api/v1';
async function login(label: string) {
  const response = await fetch(api + '/auth/login', { method: 'POST', headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: accounts[label], password }) });
  if (response.status !== 200) throw new Error(`${label} login: ${response.status}`);
  return (await response.json()).data.accessToken as string;
}
async function call(token: string, path: string, method = 'GET', body?: object, key?: string) {
  const response = await fetch(api + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
function assert(condition: boolean, message: string) { if (!condition) throw new Error(message); }
function lot(useByMs = Date.now() + 86400000) {
  return { category: 'COOKED', description: 'F4 synthetic contention lot', quantity: '4', unit: 'SERVING', preparedAt: new Date(Date.now() - 3600000).toISOString(), useBy: new Date(useByMs).toISOString(), allergens: ['UNKNOWN'], storageHistory: 'Synthetic refrigerated storage', pickupPoint: { lat: 12.9716, lng: 77.5946 }, pickupAddress: 'F4 synthetic pickup' };
}
await db.connect();
try {
  const donor = await login('DONOR');
  const orphanage = await login('ORPHANAGE');
  const rivalOrphanage = await login('ORPHANAGE_RIVAL');
  const volunteer = await login('VOLUNTEER');
  const users = await db.query<{id:string;email:string;password_hash:string}>('SELECT id,email,password_hash FROM users WHERE email = ANY($1)', [Object.values(accounts)]);
  assert(users.rowCount === 5, 'F4 synthetic users missing');
  const ids = Object.fromEntries(users.rows.map(row => [row.email, row.id]));
  const own = (label: string) => ids[accounts[label]];

  const crossRole = await Promise.all([
    call(donor, '/deliveries', 'GET'),
    call(volunteer, '/donations', 'POST', lot()),
    call(donor, '/notifications/' + randomUUID(), 'PATCH', { read: true }),
  ]);
  assert(crossRole[1].status === 403, `volunteer published donation: ${crossRole[1].status}`);
  const privateNotification = await db.query<{id:string}>('SELECT id FROM notifications WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 1', [own('ORPHANAGE')]);
  assert(!!privateNotification.rows[0], 'Orphanage has no F4 notification');
  const denied = await call(donor, '/notifications/' + privateNotification.rows[0].id, 'PATCH', { read: true });
  assert(denied.status === 404, `cross-owner notification PATCH: ${denied.status}`);

  const published = await call(donor, '/donations', 'POST', lot());
  assert(published.status === 201, `publish race lot: ${published.status}`);
  const lotId = published.data.data.id as string;
  const key = randomUUID();
  const [first, second] = await Promise.all([
    call(orphanage, `/donations/${lotId}/requests`, 'POST', {}, key),
    call(rivalOrphanage, `/donations/${lotId}/requests`, 'POST', {}, randomUUID()),
  ]);
  assert([first.status, second.status].sort().join(',') === '201,409', `reservation race: ${first.status},${second.status}`);
  const winner = first.status === 201 ? { token: orphanage, result: first, key, label: 'ORPHANAGE' } : { token: rivalOrphanage, result: second, key: '', label: 'ORPHANAGE_RIVAL' };
  const replayKey = winner.key || randomUUID();
  const deliveryId = winner.result.data.data.deliveryId as string;
  const beforeReplay = await db.query<{count:string}>('SELECT count(*)::text AS count FROM notifications WHERE owner_id = ANY($1::uuid[])', [Object.values(ids)]);
  const replay = await call(winner.token, `/donations/${lotId}/requests`, 'POST', {}, replayKey);
  if (winner.key) assert(replay.status === 201, `reservation replay: ${replay.status}`);
  const afterReplay = await db.query<{count:string}>('SELECT count(*)::text AS count FROM notifications WHERE owner_id = ANY($1::uuid[])', [Object.values(ids)]);
  if (winner.key) assert(beforeReplay.rows[0].count === afterReplay.rows[0].count, 'reservation replay added notifications');

  const hash = users.rows.find(row => row.email === accounts.VOLUNTEER)!.password_hash;
  const extra = [0, 1].map(() => ({ id: randomUUID(), email: `f4-volunteer-race-${randomUUID().slice(0,8)}@example.invalid` }));
  await db.query('BEGIN');
  try {
    for (const account of extra) {
      await db.query("INSERT INTO users(id,email,password_hash,role,approval,verified_at) VALUES ($1,$2,$3,'VOLUNTEER','APPROVED',now())", [account.id,account.email,hash]);
      await db.query("INSERT INTO profiles(user_id,display_name,adult_contact,address,service_point,available) VALUES ($1,'F4 synthetic race volunteer','Synthetic adult contact','F4 synthetic service point',ST_SetSRID(ST_MakePoint(77.5946,12.9716),4326)::geography,true)", [account.id]);
    }
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  accounts.VOLUNTEER_EXTRA_A = extra[0].email;
  accounts.VOLUNTEER_EXTRA_B = extra[1].email;
  const extraVolunteerA = await login('VOLUNTEER_EXTRA_A');
  const extraVolunteerB = await login('VOLUNTEER_EXTRA_B');
  const [claimA, claimB] = await Promise.all([
    call(extraVolunteerA, `/deliveries/${deliveryId}/claim`, 'POST', {}, randomUUID()),
    call(extraVolunteerB, `/deliveries/${deliveryId}/claim`, 'POST', {}, randomUUID()),
  ]);
  assert([claimA.status, claimB.status].sort().join(',') === '200,409', `claim race: ${claimA.status},${claimB.status}`);

  const main = await db.query<{id:string}>('SELECT d.id FROM deliveries d JOIN donations n ON n.id=d.donation_id WHERE n.donor_id=$1 AND d.volunteer_id=$2 ORDER BY n.created_at DESC LIMIT 1', [own('DONOR'), own('VOLUNTEER')]);
  assert(!!main.rows[0], 'Main browser delivery missing');
  const mainId = main.rows[0].id;
  const pickup = await call(volunteer, `/deliveries/${mainId}/pickup`, 'POST', { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT' }, randomUUID());
  assert(pickup.status === 409, `pickup without device: ${pickup.status}`);
  const location = await call(volunteer, `/deliveries/${mainId}/location`, 'POST', { consent: true, lat: 12.9716, lng: 77.5946, accuracyM: 10, capturedAt: new Date().toISOString() });
  assert(location.status === 409, `pre-pickup location: ${location.status}`);
  const receiptCode = await call(orphanage, `/deliveries/${mainId}/receipt-code`, 'POST', {});
  assert(receiptCode.status === 409, `pre-transit receipt code: ${receiptCode.status}`);

  const cancelLot = await call(donor, '/donations', 'POST', lot());
  assert(cancelLot.status === 201, `publish cancellation lot: ${cancelLot.status}`);
  const cancel = await call(donor, `/donations/${cancelLot.data.data.id}/cancel`, 'POST', { reason: 'F4 synthetic cancellation test' });
  assert(cancel.status === 200, `donor cancellation: ${cancel.status}`);
  const cancelled = await call(orphanage, `/donations/${cancelLot.data.data.id}/requests`, 'POST', {}, randomUUID());
  assert(cancelled.status === 409, `reserve cancelled lot: ${cancelled.status}`);

  const expiry = await call(donor, '/donations', 'POST', lot(Date.now() + 12000));
  assert(expiry.status === 201, `publish expiring lot: ${expiry.status}`);
  await new Promise(resolve => setTimeout(resolve, 13000));
  const expired = await call(orphanage, `/donations/${expiry.data.data.id}/requests`, 'POST', {}, randomUUID());
  assert(expired.status === 409, `reserve expired lot: ${expired.status}`);

  await db.query("UPDATE users SET approval='SUSPENDED' WHERE id=$1 AND email=$2", [own('ORPHANAGE_RIVAL'), accounts.ORPHANAGE_RIVAL]);
  let suspendedStatus: number;
  try {
    suspendedStatus = (await call(rivalOrphanage, '/notifications')).status;
    const loginResponse = await fetch(api + '/auth/login', { method: 'POST', headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: accounts.ORPHANAGE_RIVAL, password }) });
    assert(loginResponse.status === 401, `suspended login: ${loginResponse.status}`);
    assert(suspendedStatus === 401, `suspended token: ${suspendedStatus}`);
  } finally {
    await db.query("UPDATE users SET approval='APPROVED' WHERE id=$1 AND email=$2", [own('ORPHANAGE_RIVAL'), accounts.ORPHANAGE_RIVAL]);
  }
  const duplicates = await db.query('SELECT owner_id,event_id FROM notifications WHERE owner_id = ANY($1::uuid[]) GROUP BY owner_id,event_id HAVING count(*) > 1', [Object.values(ids)]);
  assert(!duplicates.rowCount, 'duplicate notification pairs');
  console.log(JSON.stringify({ reservationRace: [first.status,second.status], claimRace: [claimA.status,claimB.status], replay: replay.status, crossRolePublish: crossRole[1].status, crossOwnerNotification: denied.status, pickupWithoutDevice: pickup.status, prePickupLocation: location.status, preTransitReceiptCode: receiptCode.status, cancelledReservation: cancelled.status, expiredReservation: expired.status, suspendedToken: suspendedStatus, duplicateNotificationPairs: 0 }));
} finally { await db.end(); }
