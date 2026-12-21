import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('a backend that cannot bind exits without leaving a worker running', { timeout: 15000 }, async () => {
  const occupied = createServer();
  occupied.listen(0, '0.0.0.0');
  await once(occupied, 'listening');
  const address = occupied.address();
  assert.ok(address && typeof address !== 'string');
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(address.port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  try {
    const [code] = await once(child, 'exit');
    assert.equal(code, 1);
    assert.match(output, /EADDRINUSE/);
    assert.doesNotMatch(output, /server listening/);
  } finally {
    child.kill();
    occupied.close();
  }
});
