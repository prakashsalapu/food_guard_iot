/* global process, URL, fetch, AbortSignal */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import dotenv from 'dotenv';
import { localPoolLimit } from './dev-pool.mjs';

// Normal local startup uses .env. Isolated testing must explicitly opt in.
const local = dotenv.parse(readFileSync('.env'));
const isolated = process.argv.includes('--e2e');
let isolatedEnvironment = {};
if (isolated) {
  const database = dotenv.parse(readFileSync('.env.e2e.local'));
  for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
    const url = new URL(database[key]);
    const ref = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1]
      ?? decodeURIComponent(url.username).split('.').at(-1);
    if (ref !== 'vywwmvcnctkjmctrzdxl') throw new Error('Local development database target is not verified.');
  }
  isolatedEnvironment = database;
}
async function hasLocalFrontend() {
  try {
    const response = await fetch('http://localhost:5173', { redirect: 'error', signal: AbortSignal.timeout(2000) });
    const html = await response.text();
    return response.ok && html.includes('<title>FoodGuard</title>') && html.includes('/@vite/client');
  } catch {
    return false;
  }
}
const withFrontend = process.argv.includes('--with-frontend');
const reuseFrontend = withFrontend && await hasLocalFrontend();
if (reuseFrontend) process.stdout.write('Using the running FoodGuard frontend on localhost:5173.\n');
// Keep in-flight sign-ins alive in the paired local stack, including during builds.
const watchArgs = withFrontend ? [] : ['--watch'];
const serviceEnvironment = { ...local, ...process.env, ...isolatedEnvironment };
const poolLimit = localPoolLimit(serviceEnvironment, withFrontend);
if (poolLimit !== undefined) serviceEnvironment.DATABASE_POOL_MAX = poolLimit;
const child = spawn(process.execPath, ['--import', 'tsx', ...watchArgs, 'src/server.ts'], {
  stdio: 'inherit', env: serviceEnvironment,
});
const children = [child];
if (withFrontend && !reuseFrontend) {
  const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url));
  children.push(spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', 'localhost'], {
    cwd: frontend, stdio: 'inherit', env: process.env,
  }));
}
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const service of children) {
    if (service.exitCode === null && service.signalCode === null) service.kill('SIGTERM');
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));
for (const service of children) {
  service.once('error', error => { process.stderr.write(error.message + '\n'); stop(1); });
  service.once('exit', (code, signal) => stop(signal ? 1 : code ?? 1));
}
