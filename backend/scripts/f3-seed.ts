import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import pg from 'pg';

const raw = process.env.DATABASE_URL;
if (!raw || process.env.NODE_ENV !== 'development') throw new Error('F3 seed requires a development database.');
const url = new URL(raw);
if (url.hostname !== 'aws-0-ap-northeast-1.pooler.supabase.com' || url.pathname !== '/postgres' ||
    !url.username.endsWith('.azpwhfvzhtzfntdenclp')) throw new Error('F3 seed target mismatch.');
const password = randomBytes(24).toString('base64url');
const hash = await bcrypt.hash(password, 12);
const tag = randomUUID().slice(0, 8);
const roles = ['DONOR', 'VOLUNTEER', 'ORPHANAGE'] as const;
const client = new pg.Client({ connectionString: raw });
await client.connect();
try {
  await client.query('BEGIN');
  const accounts: Record<string, string> = {};
  for (const role of roles) {
    const id = randomUUID();
    const email = `f3-${role.toLowerCase()}-${tag}@example.invalid`;
    accounts[role] = email;
    await client.query('INSERT INTO users(id,email,password_hash,role,approval,verified_at) VALUES ($1,$2,$3,$4,$5,now())', [id,email,hash,role,'APPROVED']);
    await client.query("INSERT INTO profiles(user_id,display_name,adult_contact,address,service_point,available) VALUES ($1,$2,$3,$4,ST_SetSRID(ST_MakePoint(77.5946,12.9716),4326)::geography,$5)", [id,`F3 synthetic ${role.toLowerCase()}`,'Synthetic adult contact','F3 synthetic service point',role === 'VOLUNTEER']);
    if (role === 'ORPHANAGE') await client.query("INSERT INTO capacities(orphanage_id,unit,maximum,reserved) VALUES ($1,'SERVING',100,0)", [id]);
  }
  await client.query('COMMIT');
  await writeFile(new URL('../.env.f3b.local', import.meta.url), `FG_TEST_PASSWORD=${password}\nFG_TEST_ACCOUNTS=${JSON.stringify(accounts)}\n`, { mode: 0o600, flag: 'wx' });
  console.log('Created three verified, approved synthetic accounts and saved access in ignored backend/.env.f3b.local.');
} catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
finally { await client.end(); }
