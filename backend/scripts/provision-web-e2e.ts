import dotenv from 'dotenv';
import { readFileSync } from 'node:fs';

// Deliberately never load the application's default .env for this provisioner.
const settings = dotenv.parse(readFileSync('.env.e2e.local'));
for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
  const url = new URL(settings[key]!);
  const reference = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1]
    ?? decodeURIComponent(url.username).split('.').at(-1);
  if (reference !== 'vywwmvcnctkjmctrzdxl' || url.pathname !== '/postgres')
    throw new Error('E2E provisioning refused: wrong database project.');
}
Object.assign(process.env, settings, {
  DOTENV_CONFIG_PATH: '.env.e2e.local', DOTENV_CONFIG_OVERRIDE: 'true',
});
const { login, issueSession, updateProfile } = await import('../src/auth/service.js');
const { createProfile } = await import('../src/auth/repository.js');
const bcrypt = (await import('bcrypt')).default;
const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const accounts = [
  { role: 'DONOR', name: 'Donor Doom E2E', phone: '9000000002', lat: 17.783436, lng: 82.780013 },
  { role: 'ORPHANAGE', name: 'Orphan Dune E2E', phone: '9000000003', lat: 17.793298, lng: 82.800350 },
  { role: 'VOLUNTEER', name: 'Volunteer Veerayya E2E', phone: '9000000004', lat: 17.790075, lng: 82.790406 },
] as const;
try {
  for (const account of accounts) {
    const email = `${account.role.toLowerCase()}.e2e@example.invalid`;
    const password = settings[`E2E_${account.role}_PASSWORD`];
    if (!password) throw new Error(`Missing development password for ${account.role}.`);
    const prior = await getPrisma().user.findUnique({ where: { email } });
    if (prior && prior.role !== account.role) throw new Error('Existing test-account role mismatch.');
    const result = prior ? await login(email, password) : await getPrisma().$transaction(async tx => {
      const user = await tx.user.create({ data: { email, password_hash: await bcrypt.hash(password, 12), role: account.role, approval: 'APPROVED', policy_accepted_at: new Date(), privacy_version: '2026-12-16', terms_version: '2026-12-16' } });
      await createProfile(tx, user.id, account.name, account.phone, { lat: account.lat, lng: account.lng });
      return issueSession(user, tx);
    });
    if (!result) throw new Error('Unable to provision development account.');
    const profile = await updateProfile(result.data.user.id, account.role, {
      address: `${account.name} development fixture, Ravipalem, India`,
      ...(account.role === 'ORPHANAGE' ? { capacities: [
        { unit: 'SERVING' as const, maximum: '100' }, { unit: 'KG' as const, maximum: '50' },
      ] } : {}),
      ...(account.role === 'VOLUNTEER' ? { available: true } : {}),
    });
    console.log(JSON.stringify({ role: account.role, id: result.data.user.id,
      created: !prior, capacities: profile.capacities, available: profile.available }));
  }
  const users = await getPrisma().user.groupBy({ by: ['role'], _count: true });
  console.log(JSON.stringify({ projectReference: 'vywwmvcnctkjmctrzdxl', accounts: users }));
} finally {
  await disconnectDatabase();
}
