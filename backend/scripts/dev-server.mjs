/* global process, URL, fetch, AbortSignal */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import dotenv from 'dotenv';
import { localPoolLimit } from './dev-pool.mjs';
import { configureTestEnvironment } from './test-environment.mjs';

// Normal local startup uses .env. Isolated testing must explicitly opt in.
const isolated = process.argv.includes('--e2e');
const local = isolated ? {} : dotenv.parse(readFileSync('.env'));
if (isolated) configureTestEnvironment();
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
const serviceEnvironment = { ...local, ...process.env };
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
