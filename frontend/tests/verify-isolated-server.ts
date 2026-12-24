import { assertIsolatedBrowserServer } from '../../backend/scripts/test-environment.mjs';

export default async function verifyIsolatedServer() {
  if (process.env.FG_BROWSER_TEST === 'yes') await assertIsolatedBrowserServer();
}
