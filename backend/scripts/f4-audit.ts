import 'dotenv/config';
import { config } from 'dotenv';
import pg from 'pg';

config({ path: '.env.f4.local', quiet: true });
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS ?? '{}') as Record<string,string>;
const target = new URL(process.env.DATABASE_URL ?? '');
if (process.env.NODE_ENV !== 'development' || target.hostname !== 'aws-0-ap-northeast-1.pooler.supabase.com' || !target.username.endsWith('.azpwhfvzhtzfntdenclp')) throw new Error('F4 development target mismatch.');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const users = await db.query<{id:string;email:string}>('SELECT id,email FROM users WHERE email = ANY($1)', [Object.values(accounts)]);
  const ids = Object.fromEntries(users.rows.map(row => [row.email,row.id]));
  const donor = ids[accounts.DONOR], orphanage = ids[accounts.ORPHANAGE], volunteer = ids[accounts.VOLUNTEER];
  if (!donor || !orphanage || !volunteer) throw new Error('F4 browser accounts missing.');
  const main = await db.query<{id:string;status:string}>('SELECT d.id,d.status FROM deliveries d JOIN donations n ON n.id=d.donation_id WHERE n.donor_id=$1 AND d.orphanage_id=$2 AND d.volunteer_id=$3 ORDER BY n.created_at DESC LIMIT 1', [donor,orphanage,volunteer]);
  if (!main.rows[0]) throw new Error('Three-role F4 delivery missing.');
  const notice = await db.query<{owner_id:string;kind:string}>('SELECT owner_id,kind FROM notifications WHERE resource_id=$1', [main.rows[0].id]);
  const donorAssigned = notice.rows.some(row => row.owner_id === donor && row.kind === 'delivery-updated');
  const orphanageAssigned = notice.rows.some(row => row.owner_id === orphanage && row.kind === 'delivery-updated');
  if (!donorAssigned || !orphanageAssigned) throw new Error('Participant assignment notification missing.');
  const duplicates = await db.query('SELECT owner_id,event_id FROM notifications WHERE owner_id = ANY($1::uuid[]) GROUP BY owner_id,event_id HAVING count(*)>1', [[donor,orphanage,volunteer]]);
  if (duplicates.rowCount) throw new Error('Duplicate F4 notification owner/event pairs.');
  console.log(JSON.stringify({ mainDeliveryStatus: main.rows[0].status, donorAssignmentNotice: donorAssigned, orphanageAssignmentNotice: orphanageAssigned, duplicateNotificationPairs: 0 }));
} finally { await db.end(); }
