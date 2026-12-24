import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Public presentation checks only: no database, accounts or private API fixtures.
export default defineConfig({
  testDir: '.',
  workers: 1,
  reporter: 'list',
  outputDir: '../../test-results/homepage',
  use: {
    baseURL: 'http://localhost:5185',
    channel: 'msedge',
    reducedMotion: 'reduce',
  },
  webServer: {
    env: { VITE_API_URL: 'http://127.0.0.1:1/api' },
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command:
      'node node_modules/vite/bin/vite.js --host localhost --port 5185 --strictPort',
    url: 'http://localhost:5185',
    reuseExistingServer: false,
  },
});
