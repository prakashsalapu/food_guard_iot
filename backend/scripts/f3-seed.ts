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
const roles = ['DONOR', 'VOLUNTEER', 'ORPHANAGE'] as const;
if (roles.some(role => !/^[^@]+@example\.invalid$/.test(accounts[role] ?? '')) || new Set(roles.map(role => accounts[role])).size !== roles.length)
  throw new Error('Provide distinct synthetic FG_TEST_ACCOUNTS in the process environment.');
const client = new pg.Client({ connectionString: raw });
await client.connect();
try {
  await client.query('BEGIN');
  for (const role of roles) {
    const id = randomUUID();
    const email = accounts[role];
    await client.query('INSERT INTO users(id,email,password_hash,role,approval,verified_at) VALUES ($1,$2,$3,$4,$5,now())', [id,email,hash,role,'APPROVED']);
    await client.query("INSERT INTO profiles(user_id,display_name,adult_contact,address,service_point,available) VALUES ($1,$2,$3,$4,ST_SetSRID(ST_MakePoint(77.5946,12.9716),4326)::geography,$5)", [id,`F3 synthetic ${role.toLowerCase()}`,'Synthetic adult contact','F3 synthetic service point',role === 'VOLUNTEER']);
    if (role === 'ORPHANAGE') await client.query("INSERT INTO capacities(orphanage_id,unit,maximum,reserved) VALUES ($1,'SERVING',100,0)", [id]);
  }
  await client.query('COMMIT');
  console.log('Created three verified, approved synthetic accounts in the isolated schema.');
} catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
finally { await client.end(); }
