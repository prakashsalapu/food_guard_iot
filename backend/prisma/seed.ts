import 'dotenv/config';
import { createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { Prisma } from '../src/generated/prisma/client.js';
import { getPrisma, disconnectDatabase } from '../src/database/client.js';

// This is a development fixture, never an application workflow or admin registration path.
const seedEnvSchema = z.object({
  NODE_ENV: z.literal('development'),
  DEV_SEED_PASSWORD: z.string().min(12).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
  DEV_SEED_DATABASE_HOST: z.string().min(1),
  DEV_SEED_DATABASE_NAME: z.string().min(1),
  DATABASE_URL: z.string().url(),
});

export function assertSeedTarget(input: NodeJS.ProcessEnv) {
  const parsed = seedEnvSchema.safeParse(input);
  if (!parsed.success) throw new Error('Seed blocked: development-only settings are missing or invalid.');
  const env = parsed.data;
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.hostname.toLowerCase() !== env.DEV_SEED_DATABASE_HOST.toLowerCase() ||
      decodeURIComponent(url.pathname.slice(1)) !== env.DEV_SEED_DATABASE_NAME ||
      /(^|[.-])(prod|production|live)([.-]|$)/i.test(`${url.hostname}.${url.pathname}.${env.DEV_SEED_DATABASE_NAME}`)) {
    throw new Error('Seed blocked: database target does not match the confirmed development target.');
  }
  return env;
}

// Stable, namespaced UUIDs make reruns detectable without deleting or rewriting data.
function id(kind: string, index: number): string {
  const hex = createHash('sha256').update(`foodguard:development-seed:v1:${kind}:${index}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type Role = 'ADMIN' | 'DONOR' | 'ORPHANAGE' | 'VOLUNTEER';
type Unit = 'SERVING' | 'KG';
type Category = 'COOKED' | 'BAKERY' | 'PRODUCE' | 'OTHER';
const users: Array<{ role: Role; name: string; email: string; lat: number; lng: number }> = [
  { role: 'ADMIN', name: 'Avery Bell', email: 'admin.seed@foodguard.example.invalid', lat: 12.9716, lng: 77.5946 },
  ...['Mira Vale', 'Jonah Reed', 'Leila Hart', 'Owen Marsh', 'Nia Solis'].map((name, n) => ({
    role: 'DONOR' as const,
    name,
    email: `donor${n + 1}.seed@foodguard.example.invalid`,
    lat: n === 0 ? 17.7231 : 12.9700 + n * 0.002,
    lng: n === 0 ? 83.3012 : 77.5910 + n * 0.001,
  })),
  ...['Willow House', 'Harbor House', 'Cedar House'].map((name, n) => ({
    role: 'ORPHANAGE' as const,
    name,
    email: `orphanage${n + 1}.seed@foodguard.example.invalid`,
    lat: n === 0 ? 17.7240 : 12.9720 + n * 0.003,
    lng: n === 0 ? 83.3020 : 77.5960 + n * 0.001,
  })),
  ...['Eli Rowan', 'Sana Brooks', 'Theo Kim', 'Iris Moss', 'Noah Lane'].map((name, n) => ({ role: 'VOLUNTEER' as const, name, email: `volunteer${n + 1}.seed@foodguard.example.invalid`, lat: 12.9705 + n * 0.001, lng: 77.5920 + n * 0.001 })),
];
const donations: Array<{ category: Category; description: string; quantity: string; unit: Unit; allergens: string[] }> = [
  { category: 'COOKED', description: 'Simulated prepared rice and lentils', quantity: '24', unit: 'SERVING', allergens: ['UNKNOWN'] },
  { category: 'BAKERY', description: 'Simulated sealed wholegrain rolls', quantity: '30', unit: 'SERVING', allergens: ['WHEAT'] },
  { category: 'PRODUCE', description: 'Simulated sorted fruit crates', quantity: '12.500', unit: 'KG', allergens: ['UNKNOWN'] },
  { category: 'COOKED', description: 'Simulated vegetable stew portions', quantity: '18', unit: 'SERVING', allergens: ['UNKNOWN'] },
  { category: 'OTHER', description: 'Simulated packaged dry staples', quantity: '8.000', unit: 'KG', allergens: ['UNKNOWN'] },
  { category: 'PRODUCE', description: 'Simulated fresh vegetable crates', quantity: '15.000', unit: 'KG', allergens: ['UNKNOWN'] },
  { category: 'BAKERY', description: 'Simulated packed bread loaves', quantity: '16', unit: 'SERVING', allergens: ['WHEAT'] },
  { category: 'COOKED', description: 'Simulated packed pasta portions', quantity: '20', unit: 'SERVING', allergens: ['WHEAT'] },
  { category: 'OTHER', description: 'Simulated sealed oat packs', quantity: '6.000', unit: 'KG', allergens: ['UNKNOWN'] },
  { category: 'PRODUCE', description: 'Simulated sorted citrus boxes', quantity: '9.500', unit: 'KG', allergens: ['UNKNOWN'] },
];
const donor = (n: number) => id('user', 1 + n);
const orphanage = (n: number) => id('user', 6 + n);
const volunteer = (n: number) => id('user', 9 + n);
const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60_000);

const expected = {
  users: 14, profiles: 14, capacities: 6, donations: 10,
  food_requests: 5, deliveries: 5, iot_devices: 3,
  device_assignments: 3, sensor_readings: 100, risk_rules: 4,
  alerts: 2, notifications: 5, waste_records: 3, audit_logs: 7,
};

async function verifySeed(tx: Prisma.TransactionClient) {
  const counts = {
    users: await tx.user.count({ where: { id: { in: users.map((_, n) => id('user', n)) } } }),
    profiles: await tx.profile.count({ where: { user_id: { in: users.map((_, n) => id('user', n)) } } }),
    capacities: await tx.capacity.count({ where: { orphanage_id: { in: [orphanage(0), orphanage(1), orphanage(2)] } } }),
    donations: await tx.donation.count({ where: { id: { in: donations.map((_, n) => id('donation', n)) } } }),
    food_requests: await tx.foodRequest.count({ where: { id: { in: Array.from({ length: 5 }, (_, n) => id('request', n)) } } }),
    deliveries: await tx.delivery.count({ where: { id: { in: Array.from({ length: 5 }, (_, n) => id('delivery', n)) } } }),
    iot_devices: await tx.iotDevice.count({ where: { id: { in: Array.from({ length: 3 }, (_, n) => id('device', n)) } } }),
    device_assignments: await tx.deviceAssignment.count({ where: { id: { in: Array.from({ length: 3 }, (_, n) => id('assignment', n)) } } }),
    sensor_readings: await tx.sensorReading.count({ where: { id: { in: Array.from({ length: 100 }, (_, n) => id('reading', n)) } } }),
    risk_rules: await tx.riskRule.count({ where: { id: { in: Array.from({ length: 4 }, (_, n) => id('rule', n)) } } }),
    alerts: await tx.alert.count({ where: { id: { in: [id('alert', 0), id('alert', 1)] } } }),
    notifications: await tx.notification.count({ where: { id: { in: Array.from({ length: 5 }, (_, n) => id('notification', n)) } } }),
    waste_records: await tx.wasteRecord.count({ where: { id: { in: Array.from({ length: 3 }, (_, n) => id('waste', n)) } } }),
    audit_logs: await tx.auditLog.count({ where: { id: { in: Array.from({ length: 5 }, (_, n) => id('event', n)).concat(id('hold-event', 0), id('seed-marker', 0)) } } }),
  };
  for (const [table, expectedCount] of Object.entries(expected)) {
    if (counts[table as keyof typeof counts] !== expectedCount) throw new Error(`Seed verification failed for ${table}.`);
  }
  const workflow = await tx.$queryRaw<Array<{ valid: bigint }>>`
    SELECT count(*)::bigint AS valid FROM food_requests r
    JOIN deliveries x ON x.request_id = r.id AND x.donation_id = r.donation_id AND x.orphanage_id = r.orphanage_id
    JOIN donations d ON d.id = r.donation_id
    WHERE r.id IN (${Prisma.join(Array.from({ length: 5 }, (_, n) => id('request', n)))})
      AND ((r.status = 'ACCEPTED' AND
           ((x.status = 'DELIVERED' AND d.status = 'DISTRIBUTED') OR
            (x.status = 'REJECTED' AND d.status = 'REJECTED')))
        OR (r.status = 'CANCELLED' AND x.status = 'CANCELLED' AND d.status = 'AVAILABLE'))`;
  if (workflow[0]?.valid !== 5n) throw new Error('Seed request/delivery workflow verification failed.');
  const points = await tx.$queryRaw<Array<{ valid: bigint }>>`
    SELECT count(*)::bigint AS valid FROM profiles p
    WHERE p.user_id IN (${Prisma.join(users.map((_, n) => id('user', n)))})
      AND ST_SRID(p.service_point::geometry) = 4326`;
  if (points[0]?.valid !== 14n) throw new Error('Seed profile geography verification failed.');
  const testLocation = await tx.$queryRaw<Array<{ valid: bigint }>>`
    SELECT count(*)::bigint AS valid FROM profiles donor
    JOIN donations d ON d.id = ${id('donation', 0)}::uuid AND d.donor_id = donor.user_id
    JOIN profiles orphanage ON orphanage.user_id = ${orphanage(0)}::uuid
    WHERE donor.user_id = ${donor(0)}::uuid
      AND ST_X(d.pickup_point::geometry) = 83.3012
      AND ST_Y(d.pickup_point::geometry) = 17.7231
      AND ST_DWithin(orphanage.service_point, d.pickup_point, 1000)`;
  if (testLocation[0]?.valid !== 1n) throw new Error('Seed Postman location eligibility verification failed.');
  const badAssignments = await tx.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS count FROM device_assignments a
    JOIN deliveries d ON d.id = a.delivery_id
    WHERE a.id IN (${Prisma.join(Array.from({ length: 3 }, (_, n) => id('assignment', n)))})
      AND (a.end_at IS NULL OR a.start_at < d.pickup_at OR a.end_at > d.completed_at)`;
  if (badAssignments[0]?.count !== 0n) throw new Error('Seed assignment timeline verification failed.');
  const readings = await tx.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS count FROM sensor_readings r
    JOIN device_assignments a ON a.id = r.assignment_id AND a.device_id = r.device_id
    JOIN iot_devices d ON d.id = r.device_id
    WHERE r.id IN (${Prisma.join(Array.from({ length: 100 }, (_, n) => id('reading', n)))})
      AND (d.mode <> 'SIMULATED' OR r.captured_at < a.start_at OR r.captured_at >= a.end_at)`;
  if (readings[0]?.count !== 0n) throw new Error('Seed telemetry timeline verification failed.');
  const waste = await tx.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS count FROM waste_records w
    JOIN deliveries x ON x.id = w.delivery_id JOIN donations d ON d.id = x.donation_id
    WHERE w.id IN (${Prisma.join(Array.from({ length: 3 }, (_, n) => id('waste', n)))})
      AND (w.unit <> d.unit OR w.accepted_quantity + w.rejected_quantity <> d.quantity)`;
  if (waste[0]?.count !== 0n) throw new Error('Seed waste reconciliation verification failed.');
  return counts;
}

async function main() {
  const env = assertSeedTarget(process.env);
  const db = getPrisma();
  const identity = await db.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  if (identity[0]?.name !== env.DEV_SEED_DATABASE_NAME) throw new Error('Seed blocked: connected database identity mismatch.');
  const applied = await db.$queryRaw<Array<{ migration_name: string }>>`
    SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  const required = ['202611270000_extensions', '202611270001_initial', '202611270002_integrity'];
  if (!required.every((name) => applied.some((row) => row.migration_name === name))) {
    throw new Error('Seed blocked: required migrations are not applied.');
  }
  const passwordHash = await bcrypt.hash(env.DEV_SEED_PASSWORD, 12);
  const result = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(46016742001::bigint)`;
    const marker = await tx.auditLog.findUnique({ where: { id: id('seed-marker', 0) }, select: { id: true } });
    if (marker) return { state: 'already seeded', counts: await verifySeed(tx) };
    if (await tx.user.count({ where: { id: { in: users.map((_, n) => id('user', n)) } } })) {
      throw new Error('Seed blocked: deterministic fixture IDs already exist without the completion marker.');
    }
    const base = at(new Date(), -240);
    await tx.user.createMany({ data: users.map((user, n) => ({
      id: id('user', n), email: user.email, password_hash: passwordHash, role: user.role,
      approval: 'APPROVED', verified_at: at(base, 1), created_at: base, updated_at: base,
    })) });
    for (const [n, user] of users.entries()) {
      await tx.$executeRaw`INSERT INTO profiles(user_id,display_name,adult_contact,address,service_point,available)
        VALUES (${id('user', n)}::uuid, ${user.name}, ${`+1 202-555-${String(100 + n).padStart(4, '0')}`},
          ${`${n + 1} Fiction Lane, Demo Harbor (fictional)`},
          ST_SetSRID(ST_MakePoint(${user.lng}, ${user.lat}),4326)::geography,
          ${user.role === 'VOLUNTEER'})`;
    }
    await tx.capacity.createMany({ data: [0, 1, 2].flatMap((n) => ([
      { orphanage_id: orphanage(n), unit: 'SERVING' as const, maximum: '200', reserved: '0' },
      { orphanage_id: orphanage(n), unit: 'KG' as const, maximum: '100.000', reserved: '0' },
    ])) });
    const categories: Category[] = ['COOKED', 'BAKERY', 'PRODUCE', 'OTHER'];
    await tx.riskRule.createMany({ data: categories.map((category, n) => ({
      id: id('rule', n), category, version: 'DEMO-1', demo: true,
      parameters: { simulated: true, warningTemperatureC: 30, criticalTemperatureC: 35, gasDropFraction: 0.25, sampleSeconds: 15 },
      effective_at: at(base, -60),
    })) });
    for (const [n, item] of donations.entries()) {
      const user = users[1 + (n % 5)];
      const status = n === 0 ? 'DISTRIBUTED' : n < 3 ? 'REJECTED' : 'AVAILABLE';
      await tx.$executeRaw`INSERT INTO donations(id,donor_id,category,description,quantity,unit,allergens,storage_history,
        prepared_at,use_by,pickup_point,pickup_address,status,version,created_at)
        VALUES (${id('donation', n)}::uuid, ${donor(n % 5)}::uuid, ${item.category}::"Category", ${item.description},
          ${item.quantity}::numeric, ${item.unit}::"Unit", ${item.allergens}::text[],
          'Simulated cold-chain history: sealed and held in a controlled demonstration environment.',
          ${at(base, -10)}, ${at(base, 480)},
          ST_SetSRID(ST_MakePoint(${user.lng}, ${user.lat}),4326)::geography,
          ${`${n + 21} Fiction Market Road, Demo Harbor (fictional)`}, ${status}::"DonationStatus", ${n < 3 ? 4 : n < 5 ? 3 : 1}, ${base})`;
    }
    await tx.foodRequest.createMany({ data: Array.from({ length: 5 }, (_, n) => ({
      id: id('request', n), donation_id: id('donation', n), orphanage_id: orphanage(n % 3),
      status: n < 3 ? 'ACCEPTED' as const : 'CANCELLED' as const, created_at: at(base, 10 + n),
    })) });
    await tx.delivery.createMany({ data: Array.from({ length: 5 }, (_, n) => ({
      id: id('delivery', n), request_id: id('request', n), donation_id: id('donation', n), orphanage_id: orphanage(n % 3),
      volunteer_id: n < 3 ? volunteer(n) : null,
      status: n === 0 ? 'DELIVERED' as const : n < 3 ? 'REJECTED' as const : 'CANCELLED' as const,
      version: n < 3 ? 4 : 2,
      pickup_at: n < 3 ? at(base, 25) : null,
      completed_at: n < 3 ? at(base, 45) : null,
      checklist: n < 3 ? { identityChecked: true, packagingInspected: true, simulated: true } : Prisma.JsonNull,
      packaging: n < 3 ? 'INTACT' : null,
      rule_id: n < 3 ? id('rule', categories.indexOf(donations[n]!.category)) : null,
    })) });
    await tx.iotDevice.createMany({ data: Array.from({ length: 3 }, (_, n) => ({
      id: id('device', n), code: `SIM-FOODGUARD-DEV-${String(n + 1).padStart(2, '0')}`,
      mode: 'SIMULATED' as const, credential_ref: `development-only-placeholder-${n + 1}`,
      enabled: true, adc_max: 1023, last_seen_at: at(base, 39),
    })) });
    await tx.deviceAssignment.createMany({ data: Array.from({ length: 3 }, (_, n) => ({
      id: id('assignment', n), device_id: id('device', n), delivery_id: id('delivery', n),
      start_at: at(base, 24), end_at: at(base, 44),
    })) });
    const offsets = [0, 34, 67];
    const readings = Array.from({ length: 100 }, (_, index) => {
      const deviceIndex = index < 34 ? 0 : index < 67 ? 1 : 2;
      const sequence = index - offsets[deviceIndex]!;
      const captured = at(base, 27 + sequence * 0.25);
      const abnormal = deviceIndex === 1 && sequence >= 29;
      return {
        id: id('reading', index), assignment_id: id('assignment', deviceIndex), device_id: id('device', deviceIndex),
        boot_id: id('boot', deviceIndex), sequence: BigInt(sequence), captured_at: captured, received_at: at(captured, 0.05),
        temperature_c: abnormal ? 36 : 22 + deviceIndex + sequence * 0.04,
        humidity_pct: 55 + deviceIndex + sequence * 0.1, gas_resistance_ohm: 125000 - sequence * 35,
        pressure_hpa: 1012 + sequence * 0.02, mq2_raw: 250 + sequence, buzzer: abnormal,
        quality: 'COMPLETE' as const,
      };
    });
    await tx.sensorReading.createMany({ data: readings });
    await tx.alert.createMany({ data: [
      { id: id('alert', 0), delivery_id: id('delivery', 1), reading_id: id('reading', 65),
        rule_id: id('rule', 1), cause: 'DEMO_TEMPERATURE', severity: 'CRITICAL', status: 'RESOLVED',
        created_at: at(base, 36), resolution_actor_id: id('user', 0), resolution_at: at(base, 50),
        inspection: '[SIMULATED] Demonstration inspection', disposition: '[SIMULATED] Lot rejected and documented' },
      { id: id('alert', 1), delivery_id: id('delivery', 2), reading_id: null,
        rule_id: id('rule', 2), cause: 'DEMO_PACKAGING_CONCERN', severity: 'WARNING', status: 'RESOLVED',
        created_at: at(base, 33), resolution_actor_id: id('user', 0), resolution_at: at(base, 49),
        inspection: '[SIMULATED] Package inspection', disposition: '[SIMULATED] Lot rejected and documented' },
    ] });
    await tx.wasteRecord.createMany({ data: [0, 1, 2].map((n) => ({
      id: id('waste', n), delivery_id: id('delivery', n),
      accepted_quantity: n === 0 ? donations[n]!.quantity : '0',
      rejected_quantity: n === 0 ? '0' : donations[n]!.quantity,
      unit: donations[n]!.unit,
      reason: n === 0 ? null : '[SIMULATED] Recipient inspection rejected the lot',
      disposal_outcome: n === 0 ? null : '[SIMULATED] Returned for documented disposal',
    })) });
    await tx.auditLog.create({ data: {
      id: id('hold-event', 0), actor_id: null, entity_type: 'DELIVERY', entity_id: id('delivery', 1),
      from_state: 'IN_TRANSIT', to_state: 'HOLD',
      reason: '[SIMULATED] DEMO-1 critical temperature trend', request_id: 'development-seed-hold',
      timestamp: at(base, 35),
    } });
    await tx.auditLog.createMany({ data: Array.from({ length: 5 }, (_, n) => ({
      id: id('event', n), actor_id: null, entity_type: 'DELIVERY', entity_id: id('delivery', n),
      from_state: n === 1 ? 'HOLD' : n < 3 ? 'IN_TRANSIT' : 'AWAITING_CLAIM',
      to_state: n === 0 ? 'DELIVERED' : n < 3 ? 'REJECTED' : 'CANCELLED',
      reason: '[SIMULATED] Development fixture event', request_id: `development-seed-${n}`,
      timestamp: at(base, n < 3 ? 45 : 20),
    })) });
    await tx.notification.createMany({ data: Array.from({ length: 5 }, (_, n) => ({
      id: id('notification', n), owner_id: orphanage(n % 3), event_id: id('event', n),
      kind: 'DELIVERY_UPDATED', resource_id: id('delivery', n), created_at: at(base, n < 3 ? 45 : 20),
    })) });
    await tx.auditLog.create({ data: {
      id: id('seed-marker', 0), actor_id: null, entity_type: 'DEVELOPMENT_SEED',
      entity_id: id('seed-marker', 0), from_state: null, to_state: 'COMPLETE',
      reason: '[SIMULATED] FoodGuard development fixture v1', request_id: 'development-seed-v1',
      timestamp: at(base, 60),
    } });
    return { state: 'inserted', counts: await verifySeed(tx) };
  }, { timeout: 120_000, maxWait: 10_000 });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && /(?:^|[\\/])seed\.ts$/.test(process.argv[1])) {
  main().catch(() => {
    // Never print driver errors, connection strings, or password material.
    console.error('Development seed blocked or failed. Check target, password, migration state and database permissions.');
    process.exitCode = 1;
  }).finally(() => disconnectDatabase());
}
