import { defineConfig } from '@playwright/test';
import { assertIsolatedBrowserEnvironment } from '../../../backend/scripts/test-environment.mjs';
import { fileURLToPath } from 'node:url';
assertIsolatedBrowserEnvironment();
export default defineConfig({
  globalSetup: '../verify-isolated-server.ts',
  testDir: '.', workers: 1, reporter: 'list', timeout: 300000,
  use: { baseURL: 'http://localhost:5184', channel: 'msedge' },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'npm run dev -- --port 5184',
    url: 'http://localhost:5184', reuseExistingServer: false,
    env: { VITE_API_URL: 'http://localhost:5084/api', VITE_SOCKET_URL: 'http://localhost:5084' },
  },
});
