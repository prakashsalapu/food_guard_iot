import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { assertTestDatabase } from '../scripts/test-environment.mjs';

// Opt-in only, against an already migrated, explicitly named disposable database.
// Fixtures are isolated in a rolled-back transaction; this test never migrates or resets.
test('PostgreSQL rejects invalid and duplicate operational records', {
  skip: !process.env.TEST_DATABASE_URL || !process.env.TEST_DATABASE_NAME,
}, async () => {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) assertTestDatabase(url.toString());
  assert.equal(decodeURIComponent(url.pathname.slice(1)), process.env.TEST_DATABASE_NAME);
  const isolatedSchema = process.env.TEST_DATABASE_SCHEMA;
  if (isolatedSchema) {
    assert.match(isolatedSchema, /^fg_donations_verify_[a-f0-9]{16}$/);
    assert.equal(url.searchParams.get('schema'), isolatedSchema);
  } else assert.match(process.env.TEST_DATABASE_NAME!, /^foodguard_.*test$/);
  const db = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000, ...(isolatedSchema ? { options: `-c search_path=${isolatedSchema},public,extensions` } : {}) });
  try { await db.connect(); } catch { throw new Error('Cannot connect to the explicitly configured test database.'); }
  const id = () => randomUUID();
  const donor = id(), recipient = id(), volunteer = id(), donation = id(), request = id(), delivery = id(), device = id(), assignment = id(), boot = id();
  async function rejects(sql: string, values: unknown[], code: string) {
    await db.query('SAVEPOINT invalid_insert');
    await assert.rejects(db.query(sql, values), (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === code);
    await db.query('ROLLBACK TO SAVEPOINT invalid_insert');
    await db.query('RELEASE SAVEPOINT invalid_insert');
  }
  try {
    await db.query('BEGIN');
    for (const [user, role] of [[donor, 'DONOR'], [recipient, 'ORPHANAGE'], [volunteer, 'VOLUNTEER']]) {
      await db.query('INSERT INTO users (id,email,password_hash,role) VALUES ($1,$2,$3,$4::"Role")', [user, `${user}@example.invalid`, 'synthetic-test-hash', role]);
    }
    await rejects('INSERT INTO users(email,password_hash,role) VALUES ($1,$2,\'DONOR\')', [`${donor}@example.invalid`, 'synthetic'], '23505');
    await rejects('INSERT INTO users(email,password_hash,role) VALUES ($1,$2,\'DONOR\')', ['MixedCase@example.invalid', 'synthetic'], '23514');
    await db.query(`INSERT INTO donations(id,donor_id,category,description,quantity,unit,allergens,storage_history,prepared_at,use_by,pickup_point,pickup_address)
      VALUES($1,$2,'COOKED','test lot',10,'SERVING',ARRAY['UNKNOWN'],'test history',now(),now()+interval '1 hour',ST_SetSRID(ST_MakePoint(77,12),4326)::geography,'synthetic address')`, [donation, donor]);
    await rejects('UPDATE donations SET quantity = -1 WHERE id=$1', [donation], '23514');
    await rejects('UPDATE donations SET quantity = 1.5 WHERE id=$1', [donation], '23514');
    await rejects('UPDATE donations SET allergens = NULL WHERE id=$1', [donation], '23502');
    await db.query('INSERT INTO food_requests(id,donation_id,orphanage_id) VALUES ($1,$2,$3)', [request, donation, recipient]);
    await rejects('INSERT INTO food_requests(donation_id,orphanage_id) VALUES ($1,$2)', [donation, recipient], '23505');
    await rejects('INSERT INTO deliveries(request_id,donation_id,orphanage_id) VALUES ($1,$2,$3)', [request, donation, donor], '23503');
    await db.query('INSERT INTO deliveries(id,request_id,donation_id,orphanage_id,volunteer_id,status) VALUES ($1,$2,$3,$4,$5,\'ASSIGNED\')', [delivery, request, donation, recipient, volunteer]);
    const secondDonation = id(), secondRequest = id(), secondDelivery = id();
    await db.query(`INSERT INTO donations(id,donor_id,category,description,quantity,unit,allergens,storage_history,prepared_at,use_by,pickup_point,pickup_address)
      SELECT $1,donor_id,category,description,quantity,unit,allergens,storage_history,prepared_at,use_by,pickup_point,pickup_address FROM donations WHERE id=$2`, [secondDonation, donation]);
    await db.query('INSERT INTO food_requests(id,donation_id,orphanage_id) VALUES ($1,$2,$3)', [secondRequest, secondDonation, recipient]);
    await db.query('INSERT INTO deliveries(id,request_id,donation_id,orphanage_id) VALUES ($1,$2,$3,$4)', [secondDelivery, secondRequest, secondDonation, recipient]);
    await rejects('UPDATE deliveries SET status=\'ASSIGNED\',volunteer_id=$1 WHERE id=$2', [volunteer, secondDelivery], '23505');
    await db.query('INSERT INTO iot_devices(id,code,mode,credential_ref,adc_max) VALUES ($1,$2,\'SIMULATED\',\'test-reference\',1023)', [device, id()]);
    await db.query('INSERT INTO device_assignments(id,device_id,delivery_id,start_at) VALUES ($1,$2,$3,now())', [assignment, device, delivery]);
    await rejects('INSERT INTO device_assignments(device_id,delivery_id,start_at,end_at) VALUES ($1,$2,now(),now()+interval \'1 hour\')', [device, delivery], '23P01');
    const reading = `INSERT INTO sensor_readings(assignment_id,device_id,boot_id,sequence,captured_at,temperature_c,humidity_pct,gas_resistance_ohm,pressure_hpa,mq2_raw,buzzer,quality)
      VALUES($1,$2,$3,$4,now(),20,$5,100,1000,$6,false,'COMPLETE')`;
    await db.query(reading, [assignment, device, boot, 0, 50, 500]);
    await rejects(reading, [assignment, device, boot, 0, 50, 500], '23505');
    await rejects(reading, [assignment, device, boot, 1, 101, 500], '23514');
    await rejects(reading, [assignment, device, boot, 1, 50, 1024], '23514');
    await rejects(reading, [assignment, device, boot, -1, 50, 500], '23514');
    await rejects(reading, [assignment, id(), boot, 1, 50, 500], '23503');
    await rejects('UPDATE iot_devices SET adc_max=100 WHERE id=$1', [device], '23514');
    await rejects('INSERT INTO waste_records(delivery_id,accepted_quantity,rejected_quantity,unit) VALUES ($1,5,5,\'SERVING\')', [delivery], '23514');
    await rejects('INSERT INTO waste_records(delivery_id,accepted_quantity,rejected_quantity,unit) VALUES ($1,0,10,\'SERVING\')', [delivery], '23514');
    const { rows } = await db.query(`SELECT ST_Distance(ST_SetSRID(ST_MakePoint(0,0),4326)::geography,
      ST_SetSRID(ST_MakePoint(0,1),4326)::geography) AS metres`);
    assert.ok(rows[0].metres > 110000 && rows[0].metres < 111000);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});
