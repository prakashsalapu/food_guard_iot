import { disconnectDatabase, getPrisma } from '../src/database/client.js';

try {
  const rows = await getPrisma().user.findMany({
    where: { email: { endsWith: '.seed@foodguard.example.invalid' } },
    select: {
      role: true,
      approval: true,
      verified_at: true,
      profile: { select: { user_id: true } },
    },
  });
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const key = `${row.role}:${row.approval}:${row.verified_at ? 'verified' : 'unverified'}:${row.profile ? 'profile' : 'no-profile'}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  process.stdout.write(`${JSON.stringify(counts)}\n`);
} finally {
  await disconnectDatabase();
}
