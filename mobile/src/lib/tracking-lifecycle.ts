// Serialize native service operations and discard starts queued before a stop.
export function createTrackingLifecycle() {
 let revision = 0;
 let tail = Promise.resolve();
 const requests = new Set<AbortController>();
 const enqueue = (operation: () => Promise<void>) => { const result = tail.then(operation); tail = result.catch(() => {}); return result; };
 return {
  get revision() { return revision; },
  request() {
   const expected = revision;
   const controller = new AbortController();
   requests.add(controller);
   return { signal: controller.signal, current: () => expected === revision && !controller.signal.aborted, cancel: () => controller.abort(), finish: () => requests.delete(controller) };
  },
  start(operation: () => Promise<void>) { const expected = revision; return enqueue(async () => { if (expected === revision) await operation(); }); },
  stop(operation: () => Promise<void>) { revision++; for (const request of requests) request.abort(); requests.clear(); return enqueue(operation); },
 };
}
