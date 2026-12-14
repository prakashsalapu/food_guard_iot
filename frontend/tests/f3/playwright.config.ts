import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: '.', workers: 1, reporter: 'list', timeout: 300000, use: { baseURL: 'http://localhost:5173', channel: 'msedge' } });
