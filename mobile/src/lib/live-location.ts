export type LiveLocation = { id: string; lat: number; lng: number; capturedAt: string; accuracyM: number; stale: boolean };
export type LocalNavigationLocation = { owner: string; deliveryId: string; point: LiveLocation };

/** Local navigation continues during upload failures; this is never server arrival proof. */
export function navigationDeviceFix(position: { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } }, now = Date.now()): LiveLocation | null {
  const { timestamp, coords: c } = position;
  const age = now - timestamp;
  if (!Number.isFinite(age) || age < -30000 || age > 15000 || c.accuracy == null || !Number.isFinite(c.accuracy) || c.accuracy < 0 || c.accuracy > 50 || !Number.isFinite(c.latitude) || Math.abs(c.latitude) > 90 || !Number.isFinite(c.longitude) || Math.abs(c.longitude) > 180) return null;
  return { id: `local:${timestamp}`, lat: c.latitude, lng: c.longitude, accuracyM: c.accuracy, capturedAt: new Date(timestamp).toISOString(), stale: false };
}
export function navigationLocation(shared: LiveLocation | null, local: LocalNavigationLocation | null, owner: string | undefined, deliveryId: string, authorized: boolean): LiveLocation | null {
  if (!authorized) return null;
  return local && owner && local.owner === owner && local.deliveryId === deliveryId ? newerLocation(shared, local.point) : shared;
}

/** Follow until a user explores the map; recenter explicitly resumes following. */
export function createLocationFollow() {
  let following = true;
  return {
    get following() { return following; },
    explore() { following = false; },
    recenter() { following = true; },
  };
}

/** Android can wait indefinitely for a satellite fix indoors. Bound the UI wait. */
export async function withLocationDeadline<T>(read: () => Promise<T>, milliseconds = 20000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve().then(read), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('GPS is taking too long. Move to an open area, check precise location access and try again.')), milliseconds);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}
export function isActiveVolunteerDelivery(status: string): boolean {
  return ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(status);
}
export function trackingSnapshot<P, R>(status: string, denied: boolean, point: P | null, route: R | null) {
  const enabled = isActiveVolunteerDelivery(status);
  return { enabled, point: enabled && !denied ? point : null, route: enabled && !denied ? route : null };
}
export function completedDeliveryEvent(event: { ownerId?: string; deliveryId?: string; data?: { status?: string } } | undefined, owner: string): string | null {
  return event?.ownerId === owner && typeof event.deliveryId === 'string' && ['DELIVERED', 'REJECTED', 'CANCELLED', 'RELEASED', 'AWAITING_CLAIM'].includes(event.data?.status ?? '') ? event.deliveryId : null;
}
export function parseLiveLocation(value: unknown): LiveLocation | null {
  if (!value || typeof value !== 'object') return null;
  const point = value as Partial<LiveLocation>;
  if (typeof point.id !== 'string' || typeof point.lat !== 'number' || !Number.isFinite(point.lat) || Math.abs(point.lat) > 90 || typeof point.lng !== 'number' || !Number.isFinite(point.lng) || Math.abs(point.lng) > 180 || typeof point.accuracyM !== 'number' || !Number.isFinite(point.accuracyM) || point.accuracyM < 0 || typeof point.capturedAt !== 'string' || !Number.isFinite(Date.parse(point.capturedAt)) || typeof point.stale !== 'boolean') return null;
  return point as LiveLocation;
}
export function newerLocation(previous: LiveLocation | null, next: LiveLocation): LiveLocation {
  return previous && Date.parse(previous.capturedAt) >= Date.parse(next.capturedAt) ? previous : next;
}

export function shouldRetryGpsUpload(status: number | undefined, attempt: number, fixAgeMs: number): boolean {
  return (status === undefined || status >= 500) && attempt < 2 && fixAgeMs >= 0 && fixAgeMs < 10000;
}

export function gpsUploadCooldown(status: number | undefined): number {
  // A rejected timestamp is unlikely to become valid on the next GPS callback.
  return status === 409 ? 30000 : 4000;
}

// Match the map's freshness and accuracy requirements without changing GPS uploads.
export function gpsLiveStatusDuration(capturedAt: number, accuracyM: number, now: number): number {
  const age = now - capturedAt;
  if (![capturedAt, accuracyM, now, age].every(Number.isFinite) || accuracyM < 0 || accuracyM > 100 || age < -30000 || age >= 55000) return 0;
  return 55000 - age;
}

// HTTP Date is rounded down to seconds. Wait conservatively without changing the fix.
export function gpsTimestampRetryDelay(capturedAt: number, serverDate: string | null | undefined, now: number): number | null {
  const server = serverDate ? Date.parse(serverDate) : NaN;
  const age = now - capturedAt;
  const delay = capturedAt - server + 250;
  if (![capturedAt, server, now, age, delay].every(Number.isFinite) || age < -10000 || age > 15000 || delay <= 0 || delay > 10000 || age + delay > 14000) return null;
  return Math.ceil(delay);
}

/** Reuse a recent accurate fix before waiting for a new high-accuracy acquisition. */
export async function claimLocation<T extends { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } }>(cached: () => Promise<T | null>, current: () => Promise<T>): Promise<T> {
  const last = await withLocationDeadline(cached, 1500).catch(() => null);
  return last && navigationDeviceFix(last) ? last : withLocationDeadline(current);
}

export function stableDeliveryAssignment(previous: { owner: string; id: string } | undefined, owner: string, id: string | undefined) {
  return id ? previous?.owner === owner && previous.id === id ? previous : { owner, id } : undefined;
}
