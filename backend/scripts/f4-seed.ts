import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile, access } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import pg from 'pg';

const raw = process.env.DATABASE_URL;
if (!raw || process.env.NODE_ENV !== 'development') throw new Error('F4 fixture requires development mode.');
const url = new URL(raw);
if (url.hostname !== 'aws-0-ap-northeast-1.pooler.supabase.com' || url.pathname !== '/postgres' || !url.username.endsWith('.azpwhfvzhtzfntdenclp')) throw new Error('F4 target mismatch.');
const output = new URL(process.env.FG_FIXTURE_FILE === 'final' ? '../.env.final.local' : '../.env.f4.local', import.meta.url);
try { await access(output); throw new Error('F4 fixture already exists.'); } catch (error) { if (error instanceof Error && error.message === 'F4 fixture already exists.') throw error; }
const password = randomBytes(24).toString('base64url');
const hash = await bcrypt.hash(password, 12);
const tag = randomUUID().slice(0, 8);
const roles = ['DONOR', 'ORPHANAGE', 'ORPHANAGE_RIVAL', 'VOLUNTEER', 'VOLUNTEER_RIVAL'] as const;
const db = new pg.Client({ connectionString: raw });
await db.connect();
try {
  await db.query('BEGIN');
  const accounts: Record<string, string> = {};
  for (const label of roles) {
    const role = label.startsWith('ORPHANAGE') ? 'ORPHANAGE' : label.startsWith('VOLUNTEER') ? 'VOLUNTEER' : 'DONOR';
    const id = randomUUID(), email = `f4-${label.toLowerCase()}-${tag}@example.invalid`;
    accounts[label] = email;
    await db.query('INSERT INTO users(id,email,password_hash,role,approval,verified_at) VALUES ($1,$2,$3,$4,$5,now())', [id,email,hash,role,'APPROVED']);
    await db.query("INSERT INTO profiles(user_id,display_name,adult_contact,address,service_point,available) VALUES ($1,$2,'Synthetic adult contact','F4 synthetic service point',ST_SetSRID(ST_MakePoint(77.5946,12.9716),4326)::geography,$3)", [id,`F4 synthetic ${label.toLowerCase()}`,role === 'VOLUNTEER']);
    if (role === 'ORPHANAGE') await db.query("INSERT INTO capacities(orphanage_id,unit,maximum,reserved) VALUES ($1,'SERVING',100,0)", [id]);
  }
  await db.query('COMMIT');
  await writeFile(output, `FG_TEST_PASSWORD=${password}\nFG_TEST_ACCOUNTS=${JSON.stringify(accounts)}\n`, { mode: 0o600, flag: 'wx' });
  console.log(`Created five verified synthetic accounts; access saved in ignored ${output.pathname.split('/').at(-1)}.`);
} catch (error) { await db.query('ROLLBACK').catch(() => undefined); throw error; }
finally { await db.end(); }
