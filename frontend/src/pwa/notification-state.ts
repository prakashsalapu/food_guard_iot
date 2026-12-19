// Shared by pages and the service worker. Store event IDs and device preferences only.
export type LiveNotification = {
  eventId: string;
  ownerId: string;
  createdAt: string;
  notificationId?: string;
  severity?: string;
};
export const soundPreferenceKey = 'foodguard-notification-sound';
let database: Promise<IDBDatabase> | undefined;
function openState() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open('foodguard-push-events', 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('seen')) request.result.createObjectStore('seen', { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains('settings')) request.result.createObjectStore('settings', { keyPath: 'id' });
    };
    request.onerror = () => { database = undefined; reject(request.error); };
    request.onblocked = () => { blocked = true; database = undefined; reject(new Error('Notification storage is busy.')); };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
  });
}
export function isLiveNotification(value: unknown): value is LiveNotification {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<LiveNotification>;
  return typeof event.eventId === 'string' && !!event.eventId && typeof event.ownerId === 'string' && !!event.ownerId &&
    typeof event.createdAt === 'string' && Number.isFinite(Date.parse(event.createdAt));
}
export function isFreshNotification(event: LiveNotification, since = 0) {
  const at = Date.parse(event.createdAt);
  return at >= since && at >= Date.now() - 60000 && at <= Date.now() + 5000;
}
export async function claimNotification(event: LiveNotification, systemDisplay = false): Promise<{ sound: boolean; display: boolean }> {
  const db = await openState();
  return new Promise((resolve, reject) => {
    // Read/write transactions serialize claims across every tab and the worker.
    const tx = db.transaction('seen', 'readwrite');
    const store = tx.objectStore('seen');
    const id = `${event.ownerId}:${event.eventId}`;
    const prior = store.get(id);
    let sound = false;
    let display = false;
    prior.onsuccess = () => {
      sound = !prior.result;
      display = systemDisplay && !prior.result?.displayed;
      store.put({ id, at: Date.now(), displayed: systemDisplay || prior.result?.displayed === true });
    };
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (item) { if (item.value.at < Date.now() - 7 * 86400000) item.delete(); item.continue(); }
    };
    tx.oncomplete = () => resolve({ sound, display });
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Notification storage is unavailable.'));
  });
}
export async function saveSoundPreference(enabled: boolean) {
  const db = await openState();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ id: soundPreferenceKey, enabled });
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Unable to save notification sound.'));
  });
}
export async function readSoundPreference(): Promise<boolean | undefined> {
  const db = await openState();
  return new Promise((resolve, reject) => {
    const request = db.transaction('settings').objectStore('settings').get(soundPreferenceKey);
    request.onsuccess = () => resolve(typeof request.result?.enabled === 'boolean' ? request.result.enabled : undefined);
    request.onerror = () => reject(request.error);
  });
}
