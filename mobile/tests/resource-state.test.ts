import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ResourceState, resourceState, clearResourceOwner } from '../src/lib/resource-state.ts';

test('a committed delivery cannot be overwritten by an older in-flight screen read', async () => {
  const entry = new ResourceState<string>();
  let finish!: (value: string) => void;
  const pending = entry.refresh(() => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  entry.replace('IN_TRANSIT');
  finish('ASSIGNED'); await pending;
  assert.equal(entry.snapshot().value, 'IN_TRANSIT');
});

test('a forced refresh requested after a committed update is not lost behind an older read', async () => {
  const entry = new ResourceState<string>();
  let finish!: (value: string) => void;
  let reloaded = false;
  const pending = entry.refresh(() => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  entry.replace('PICKED_UP');
  entry.refresh(async () => { reloaded = true; return 'IN_TRANSIT'; }, true);
  finish('ASSIGNED');
  await pending;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(reloaded, true);
  assert.equal(entry.snapshot().value, 'IN_TRANSIT');
});

test('clearing a resource discards a queued refresh from the previous session', async () => {
  const entry = new ResourceState<string>();
  let finish!: (value: string) => void;
  let reloaded = false;
  const pending = entry.refresh(() => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  entry.refresh(async () => { reloaded = true; return 'private'; }, true);
  entry.clear();
  finish('private');
  await pending;
  assert.equal(reloaded, false);
  assert.equal(entry.snapshot().value, undefined);
});

test('cached screens survive connection failures and clear on confirmed access denial', async () => {
  const entry = new ResourceState<string>(); entry.replace('authorized');
  await entry.refresh(async () => { throw new Error('offline'); }, true);
  assert.equal(entry.snapshot().value, 'authorized');
  await entry.refresh(async () => { throw Object.assign(new Error('denied'), { status: 403 }); }, true);
  assert.equal(entry.snapshot().value, undefined);
});

test('shared protected photos download once and are erased on logout', async () => {
  const photo = resourceState<string>('photo-owner', 1, '/v1/photos/image?width=256');
  let downloads = 0;
  const read = async () => { downloads++; return 'data:image/png;base64,AA=='; };
  await Promise.all([photo.refresh(read), photo.refresh(read)]);
  await photo.refresh(read);
  assert.equal(downloads, 1);
  clearResourceOwner('photo-owner');
  assert.equal(photo.snapshot().value, undefined);
});
