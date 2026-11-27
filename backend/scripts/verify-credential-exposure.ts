import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL missing.');
const password = new URL(url).password;
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: resolve('..') })
  .toString('utf8').split('\0').filter(Boolean);
const candidates = [url, password, decodeURIComponent(password)].filter((value) => value.length >= 8);
const exposed = tracked.filter((path) => {
  const file = readFileSync(resolve('..', path));
  if (file.includes(0)) return false;
  const content = file.toString('utf8');
  return candidates.some((value) => content.includes(value));
});
if (exposed.length) {
  console.error(`Credential exposure detected in ${exposed.length} tracked file(s).`);
  process.exitCode = 1;
} else {
  console.log(`No configured database URL or password found in ${tracked.length} tracked text files.`);
}
