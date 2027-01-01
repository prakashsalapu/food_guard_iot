type Snapshot<T> = { value: T | undefined; error: string; loading: boolean };

/** Memory-only, owner-scoped screen data. Refreshes never discard an authorized result. */
export class ResourceState<T> {
  private state: Snapshot<T> = { value: undefined, error: '', loading: false };
  private listeners = new Set<() => void>();
  private pending?: Promise<void>;
  private queued?: () => Promise<T>;
  private updatedAt = 0;
  private version = 0;
  private readonly maxAgeMs: number;
  constructor(maxAgeMs = 10000) { this.maxAgeMs = maxAgeMs; }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(next: Snapshot<T>) { this.state = next; this.listeners.forEach(listener => listener()); }
  private accept(value: T) { this.updatedAt = Date.now(); this.publish({ value, error: '', loading: false }); }
  replace(value: T) { this.version++; this.queued = undefined; this.accept(value); }
  clear() { this.version++; this.queued = undefined; this.updatedAt = 0; this.publish({ value: undefined, error: '', loading: false }); }
  refresh(load: () => Promise<T>, force = false): Promise<void> {
    if (this.pending) { if (force) this.queued = load; return this.pending; }
    if (!force && this.updatedAt && Date.now() - this.updatedAt < this.maxAgeMs) return Promise.resolve();
    const version = this.version;
    this.publish({ ...this.state, loading: true, error: '' });
    const work = Promise.resolve().then(load).then(value => {
      if (version === this.version) this.accept(value);
    }, error => {
      if (version !== this.version) return;
      const denied = [401, 403, 404].includes(Number(error?.status));
      if (denied) this.updatedAt = 0;
      this.publish({ value: denied ? undefined : this.state.value, error: error instanceof Error ? error.message : 'Unable to connect.', loading: false });
    }).finally(() => {
      this.pending = undefined;
      const queued = this.queued; this.queued = undefined;
      // replace() and clear() discard older queued work. Any request queued
      // afterward belongs to the current state and must still run.
      if (queued) void this.refresh(queued, true);
    });
    this.pending = work;
    return work;
  }
}

const resources = new Map<string, ResourceState<unknown>>();
export function resourceState<T>(owner: string, generation: number, key: string): ResourceState<T> {
  const scoped = JSON.stringify([owner, generation, key]);
  let value = resources.get(scoped);
  if (!value) {
    value = new ResourceState<unknown>(key.startsWith('/v1/photos/') ? Infinity : 10000); resources.set(scoped, value);
    if (resources.size > 64) resources.delete(resources.keys().next().value!);
  }
  return value as ResourceState<T>;
}
export function clearResourceOwner(owner: string | null) {
  if (!owner) return;
  for (const [key, value] of resources) if ((JSON.parse(key) as string[])[0] === owner) { value.clear(); resources.delete(key); }
}
