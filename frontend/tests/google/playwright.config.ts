import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: '.', workers: 1, reporter: 'list', outputDir: '../../test-results/google',
  use: { baseURL: 'http://localhost:5188', channel: 'msedge', reducedMotion: 'reduce' },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'node node_modules/vite/bin/vite.js --host localhost --port 5188 --strictPort',
    url: 'http://localhost:5188', reuseExistingServer: false,
    env: { VITE_GOOGLE_CLIENT_ID: 'ui-test-client', VITE_API_URL: 'http://localhost:5001/api' },
  },
});
