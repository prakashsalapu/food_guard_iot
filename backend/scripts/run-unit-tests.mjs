import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import process from 'node:process';

// Unit tests must never inherit production credentials or opt-in integration
// flags. The unreachable URL lets repository doubles construct Prisma safely.
const env = {};
for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
  if (process.env[key]) env[key] = process.env[key];
}
Object.assign(env, {
  NODE_ENV: 'test', FG_UNIT_TEST: '1',
  DOTENV_CONFIG_PATH: join(tmpdir(), 'foodguard-nonexistent-unit-test-env'),
  DATABASE_URL: 'postgresql://fixture:fixture@127.0.0.1:1/foodguard_test',
  JWT_SECRET: 'foodguard-unit-test-secret-not-for-production',
});
const files = readdirSync('tests').filter(name => name.endsWith('.test.ts')).map(name => join('tests', name));
const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], { env, stdio: 'inherit' });
process.exit(result.status ?? 1);
