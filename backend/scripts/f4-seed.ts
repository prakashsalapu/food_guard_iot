import './isolated-test-preload.mjs';
import { assertIsolatedBrowserEnvironment } from './test-environment.mjs';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import pg from 'pg';

assertIsolatedBrowserEnvironment();
const raw = process.env.DATABASE_URL!;
const password = process.env.FG_TEST_PASSWORD;
if (!password || password.length < 24) throw new Error('Provide a strong synthetic FG_TEST_PASSWORD in the process environment.');
const accounts = JSON.parse(process.env.FG_TEST_ACCOUNTS ?? '{}') as Record<string, string>;
const hash = await bcrypt.hash(password, 12);
const roles = ['DONOR', 'ORPHANAGE', 'ORPHANAGE_RIVAL', 'VOLUNTEER', 'VOLUNTEER_RIVAL'] as const;
if (roles.some(role => !/^[^@]+@example\.invalid$/.test(accounts[role] ?? '')) || new Set(roles.map(role => accounts[role])).size !== roles.length)
  throw new Error('Provide distinct synthetic FG_TEST_ACCOUNTS in the process environment.');
const db = new pg.Client({ connectionString: raw });
await db.connect();
try {
  await db.query('BEGIN');
  for (const label of roles) {
    const role = label.startsWith('ORPHANAGE') ? 'ORPHANAGE' : label.startsWith('VOLUNTEER') ? 'VOLUNTEER' : 'DONOR';
    const id = randomUUID(), email = accounts[label];
    await db.query('INSERT INTO users(id,email,password_hash,role,approval,verified_at) VALUES ($1,$2,$3,$4,$5,now())', [id,email,hash,role,'APPROVED']);
    await db.query("INSERT INTO profiles(user_id,display_name,adult_contact,address,service_point,available) VALUES ($1,$2,'Synthetic adult contact','F4 synthetic service point',ST_SetSRID(ST_MakePoint(77.5946,12.9716),4326)::geography,$3)", [id,`F4 synthetic ${label.toLowerCase()}`,role === 'VOLUNTEER']);
    if (role === 'ORPHANAGE') await db.query("INSERT INTO capacities(orphanage_id,unit,maximum,reserved) VALUES ($1,'SERVING',100,0)", [id]);
  }
  await db.query('COMMIT');
  console.log('Created five verified synthetic accounts in the isolated schema.');
} catch (error) { await db.query('ROLLBACK').catch(() => undefined); throw error; }
finally { await db.end(); }
