import { defineConfig } from '@playwright/test';
import { assertIsolatedBrowserEnvironment } from '../backend/scripts/test-environment.mjs';
if (process.env.FG_BROWSER_TEST === 'yes') assertIsolatedBrowserEnvironment();
// Started by backend/scripts/verify-frontend-auth.ts; never use application accounts.
export default defineConfig({
  globalSetup: './tests/verify-isolated-server.ts',
  testDir: './tests/browser',
  workers: 1,
  fullyParallel: false,
  timeout: 45000,
  reporter: 'list',
  outputDir: './test-results/browser',
  use: {
    actionTimeout: 30000,
    navigationTimeout: 45000,
    baseURL: 'http://localhost:5184',
    channel: 'msedge',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'npm run dev -- --port 5184',
    url: 'http://localhost:5184',
    reuseExistingServer: false,
    env: { VITE_API_URL: 'http://localhost:5084/api', VITE_SOCKET_URL: 'http://localhost:5084' },
  },
});
