export type NativePush = { eventId: string; notificationId: string; ownerId: string; createdAt: string; path: string; title?: string; body?: string; severity?: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseNativePush(value: unknown, now = Date.now(), maxAgeMs = 3600000): NativePush | null {
  if (!value || typeof value !== 'object') return null;
  const p = value as Partial<NativePush>;
  if (![p.eventId, p.notificationId, p.ownerId].every(id => typeof id === 'string' && uuid.test(id)) || typeof p.path !== 'string' || typeof p.createdAt !== 'string') return null;
  const age = now - Date.parse(p.createdAt);
  if (!Number.isFinite(age) || age < -30000 || age > maxAgeMs) return null;
  return p as NativePush;
}

/** Translate only known backend paths into existing native routes. Never open arbitrary URLs. */
export function nativePushDestination(path: string, role: string): { pathname: string; params: Record<string, string> } | null {
  const home = role.toLowerCase();
  if (!['donor', 'orphanage', 'volunteer', 'admin'].includes(home)) return null;
  if (role === 'VOLUNTEER' && path === '/volunteer/tasks') return { pathname: '/volunteer/tasks', params: {} };
  const request = path.match(/^\/(donor|orphanage)\/requests\?requirement=([0-9a-f-]+)$/i);
  if (request && request[1] === home && uuid.test(request[2])) return { pathname: role === 'DONOR' ? '/donor/activity' : '/orphanage/requests', params: { requirement: request[2], ...(role === 'DONOR' ? { view: 'requests' } : {}) } };
  const resource = path.match(/^\/(donor|orphanage|volunteer|admin)\/(donations|deliveries|history)\/([0-9a-f-]+)$/i);
  if (!resource || resource[1] !== home || !uuid.test(resource[3])) return null;
  if (resource[2] === 'donations') {
    if (role === 'DONOR') return { pathname: '/donor/detail', params: { id: resource[3] } };
    if (role === 'ORPHANAGE') return { pathname: '/orphanage/food', params: { id: resource[3] } };
    return null;
  }
  return { pathname: `/${home}/delivery`, params: { id: resource[3] } };
}

export function taskPushData(data: unknown): unknown {
  if (!data || typeof data !== 'object' || !('data' in data)) return null;
  const nested = data.data;
  if (!nested || typeof nested !== 'object') return null;
  // Android preserves flat FCM fields and also copies its plain-text body into
  // dataString. Only Expo's JSON-envelope format requires decoding dataString.
  if ('eventId' in nested && 'ownerId' in nested) return nested;
  if ('dataString' in nested && typeof nested.dataString === 'string') {
    try { return JSON.parse(nested.dataString); } catch { return null; }
  }
  return nested;
}
