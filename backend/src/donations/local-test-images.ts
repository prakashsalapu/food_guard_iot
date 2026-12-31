import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import type { ImageProvider } from './photos.js';

// Called only by the guarded local test backend. Image decoding, ownership,
// publication and idempotency are handled by the normal photo service.
export function localTestImages(): ImageProvider {
  const directory = join(tmpdir(), 'foodguard-mobile-test-images');
  const path = (key: string) =>
    join(directory, createHash('sha256').update(key).digest('hex'));
  return {
    async upload(key, buffer) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeFile(path(key), buffer, { flag: 'wx', mode: 0o600 });
    },
    download: (key) => readFile(path(key)),
    async destroy(key) {
      try {
        await unlink(path(key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    },
  };
}
