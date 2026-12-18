import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const baseline = process.env.FG_PERF_BASELINE === 'yes';
export default defineConfig({
  testDir: '.', workers: 1, timeout: 120000, reporter: 'list',
  outputDir: '../../test-results/performance',
  use: { baseURL: 'http://localhost:5189', channel: 'msedge', reducedMotion: 'reduce' },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: `node node_modules/vite/bin/vite.js preview --host localhost --port 5189 --strictPort --outDir ${baseline ? '.qa-baseline-dist' : 'dist'}`,
    url: 'http://localhost:5189', reuseExistingServer: false,
  },
});
