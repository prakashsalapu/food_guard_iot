import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: '.',
  workers: 1,
  reporter: 'list',
  timeout: 45000,
  outputDir: '../../test-results/auth-ui',
  use: {
    baseURL: 'http://localhost:5187',
    channel: 'msedge',
    reducedMotion: 'reduce',
  },
  webServer: {
    env: { VITE_GOOGLE_CLIENT_ID: '', VITE_API_URL: 'http://127.0.0.1:1/api' },
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command:
      'node node_modules/vite/bin/vite.js --host localhost --port 5187 --strictPort',
    url: 'http://localhost:5187',
    reuseExistingServer: false,
  },
});
