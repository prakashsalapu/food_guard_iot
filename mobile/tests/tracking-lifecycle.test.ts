import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTrackingLifecycle } from '../src/lib/tracking-lifecycle.ts';
test('completion stops an in-flight service start and cancels queued obsolete starts', async () => {
 const lifecycle = createTrackingLifecycle(); const events: string[] = [];
 let release!: () => void; let entered!: () => void;
 const starting = new Promise<void>(resolve => { entered = resolve; });
 const gate = new Promise<void>(resolve => { release = resolve; });
 const first = lifecycle.start(async () => { entered(); await gate; events.push('started'); });
 await starting;
 const stale = lifecycle.start(async () => { events.push('stale start'); });
 const stopped = lifecycle.stop(async () => { events.push('stopped'); });
 release(); await Promise.all([first, stale, stopped]);
 assert.deepEqual(events, ['started','stopped']);
 await lifecycle.start(async () => { events.push('new delivery started'); });
 assert.equal(events.at(-1),'new delivery started');
});
test('failed native operation does not prevent a subsequent stop', async () => {
 const lifecycle = createTrackingLifecycle(); let stopped = false;
 await assert.rejects(lifecycle.start(async () => { throw new Error('native failure'); }));
 await lifecycle.stop(async () => { stopped = true; });
 assert.equal(stopped,true);
});

test('completion cancels uploads even while credentials or delivery detail are being read', async () => {
 const lifecycle = createTrackingLifecycle();
 const lease = lifecycle.request();
 let release!: () => void;
 let uploads = 0;
 const read = new Promise<void>(resolve => { release = resolve; });
 const task = (async () => { await read; if (lease.current()) uploads++; lease.finish(); })();
 const stopped = lifecycle.stop(async () => {});
 assert.equal(lease.signal.aborted, true);
 release(); await Promise.all([stopped, task]);
 assert.equal(uploads, 0);
 const next = lifecycle.request();
 assert.equal(next.current(), true);
 assert.equal(lease.current(), false);
 next.finish();
});
