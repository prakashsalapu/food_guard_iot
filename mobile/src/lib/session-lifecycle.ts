export class SessionGeneration {
  private value = 0;
  current() { return this.value; }
  advance() { this.value += 1; }
  isCurrent(value: number) { return value === this.value; }
}

export function connectionError() {
  return 'Cannot connect to FoodGuard. Check your connection and tap Retry.';
}

/** Bounded jitter prevents recovering devices from reconnecting in lockstep. */
export function reconnectDelay(base: number, random = Math.random()): number {
  return Math.round(Math.min(30000, Math.max(1000, base)) * (0.8 + Math.max(0, Math.min(1, random)) * 0.2));
}

export function requestFeedback(status: number): string {
  if (status === 401) return 'Please sign in again.';
  if (status === 403) return 'Your account cannot perform this action.';
  if (status === 404) return 'This item is no longer available.';
  if (status === 409) return 'This item has changed. Refresh and try again.';
  if (status === 429) return 'Please wait a moment before trying again.';
  if (status >= 500) return connectionError();
  return 'We could not complete that request. Check your details and try again.';
}

/** Bound network stalls without replaying writes or overriding caller cancellation. */
export async function boundedFetch(input: string, options: RequestInit, send: typeof fetch = fetch, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(abort, timeoutMs);
  try { return await send(input, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
}
