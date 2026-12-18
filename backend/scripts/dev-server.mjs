/* global process, URL */
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import dotenv from 'dotenv';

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
const child = spawn(process.execPath, ['--import', 'tsx', '--watch', 'src/server.ts'], {
  stdio: 'inherit', env: { ...local, ...process.env, ...isolatedEnvironment },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => { process.exitCode = signal ? 1 : code ?? 1; });
