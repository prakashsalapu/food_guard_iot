import dotenv from 'dotenv';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const settings = dotenv.parse(readFileSync('.env.e2e.local'));
for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
  const url = new URL(settings[key]!);
  if (decodeURIComponent(url.username).split('.').at(-1) !== 'vywwmvcnctkjmctrzdxl')
    throw new Error('Cleanup refused: wrong development database.');
}
Object.assign(process.env, settings, { DOTENV_CONFIG_PATH: '.env.e2e.local', DOTENV_CONFIG_OVERRIDE: 'true' });
const { getPrisma, disconnectDatabase } = await import('../src/database/client.js');
const { login } = await import('../src/auth/service.js');
const { verifyAccess } = await import('../src/auth/security.js');
const { photoService } = await import('../src/donations/photos.js');
const { cancelDonation } = await import('../src/donations/service.js');
const { transaction } = await import('../src/donations/repository.js');
const { retryProfileImageCleanup } = await import('../src/auth/profile-image.js');
const root = '../frontend/test-results/development-e2e';
const manifest = new Map<string, string>();
for (const file of readdirSync(root).filter(file => /^workflow-[a-z0-9]+\.json$/.test(file))) {
  const report = JSON.parse(readFileSync(`${root}/${file}`, 'utf8')) as { project?: string; results?: Array<{ name: string; evidence?: { id?: string; photoId?: string } }> };
  if (report.project !== 'vywwmvcnctkjmctrzdxl') continue;
  for (const result of report.results ?? [])
    if (result.name === 'Publish donation through UI with real photo and Geoapify address' && result.evidence?.photoId && result.evidence.id)
      manifest.set(result.evidence.photoId, result.evidence.id);
}
try {
  const session = await login('donor.e2e@example.invalid', settings.E2E_DONOR_PASSWORD!);
  const identity = verifyAccess(session.data.accessToken);
  const principal = { id: identity.userId, sessionId: identity.sessionId, role: 'DONOR' as const, approval: 'APPROVED' as const, verified: false };
  const cleaned = [];
  for (const [photoId, donationId] of manifest) {
    const photo = await getPrisma().photo.findUnique({ where: { id: photoId }, include: { donations: true } });
    if (!photo) continue;
    if (photo.donor_id !== principal.id || photo.donations.some(d => d.id !== donationId || !d.description.startsWith('E2E ')) ||
        !/^foodguard\/(?:donations|development\/e2e)\/[0-9a-f-]{36}$/.test(photo.private_asset_key))
      throw new Error('Cleanup refused: asset is not an exact manifest-owned development fixture.');
    const donation = photo.donations[0];
    if (donation && !['AVAILABLE', 'CANCELLED', 'EXPIRED'].includes(donation.status))
      throw new Error('Cleanup refused: test donation is still allocated or in custody.');
    if (donation?.status === 'AVAILABLE') await cancelDonation(principal, donation.id, 'Development E2E test completed; do not distribute.', 'e2e-cleanup');
    // Fixture teardown only: keep historical records, detach the exact manifest
    // photo, then use the existing owner-authorized provider removal service.
    await transaction(async tx => {
      await tx.donation.updateMany({ where: { id: donationId, donor_id: principal.id, photo_id: photoId }, data: { photo_id: null, version: { increment: 1 } } });
    });
    await photoService().remove(principal, photoId);
    cleaned.push({ photoId, donationId, asset: photo.private_asset_key, deleted: true });
  }
  const jobs = await getPrisma().profileImageCleanup.findMany();
  for (const job of jobs) {
    const owner = await getPrisma().user.findUnique({ where: { id: job.owner_id }, select: { email: true } });
    if (!job.asset_key.startsWith('foodguard/development/e2e/') || !owner?.email.endsWith('.e2e@example.invalid'))
      throw new Error('Cleanup refused: profile image is outside the development test scope.');
  }
  await retryProfileImageCleanup();
  const remainingProfileJobs = await getPrisma().profileImageCleanup.count();
  writeFileSync(`${root}/cloudinary-cleanup.json`, JSON.stringify({ project: 'vywwmvcnctkjmctrzdxl', cleaned, profileJobsChecked: jobs.length, remainingProfileJobs }, null, 2));
  console.log(JSON.stringify({ cleanedTestAssets: cleaned.length, remainingProfileJobs, productionAssetsTouched: false }));
} finally { await disconnectDatabase(); }
