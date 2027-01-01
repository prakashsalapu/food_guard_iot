import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { apiRoot } from './api';
import { AppState } from 'react-native';
import { refreshNativeSession } from './session-refresh';
import { createTrackingLifecycle } from './tracking-lifecycle';
import { gpsTimestampRetryDelay } from './live-location';

export const trackingTask = 'foodguard.delivery.location.v1';
const storageKey = 'foodguard.delivery.location.session.v1';
type Tracking = { owner: string; delivery: string; token: string };
let working = false;
const lifecycle = createTrackingLifecycle();
const isForeground = () => AppState.currentState === 'active';
export function stopBackgroundTracking() {
  return lifecycle.stop(async () => {
    try { await SecureStore.deleteItemAsync(storageKey); }
    finally { if (await Location.hasStartedLocationUpdatesAsync(trackingTask)) await Location.stopLocationUpdatesAsync(trackingTask); }
  });
}
export function startBackgroundTracking(session: Tracking) {
  return lifecycle.start(async () => {
    if (!isForeground()) return;
    const previous = await SecureStore.getItemAsync(storageKey);
    const next = JSON.stringify({ ...session, version: 2 });
    if (previous !== next) await SecureStore.setItemAsync(storageKey, next);
    if (previous && JSON.parse(previous).version === 2 && await Location.hasStartedLocationUpdatesAsync(trackingTask)) return;
    if (!isForeground()) return;
    await Location.startLocationUpdatesAsync(trackingTask, { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 0, deferredUpdatesInterval: 5000, pausesUpdatesAutomatically: false, foregroundService: { notificationTitle: 'FoodGuard delivery tracking', notificationBody: 'Sharing your live location during your active delivery.', killServiceOnDestroy: true } });
  });
}
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(trackingTask, async ({ data, error }) => {
  if (working || error || !data?.locations?.length || isForeground()) return;
  working = true;
  // Acquire before the first asynchronous read so completion also cancels tasks
  // that have not reached fetch yet.
  const lease = lifecycle.request();
  try {
    const raw = await SecureStore.getItemAsync(storageKey);
    if (!lease.current()) return;
    if (!raw) { await stopBackgroundTracking(); return; }
    const session = JSON.parse(raw) as Tracking;
    const base = apiRoot();
    if (!base.startsWith('https://')) { await stopBackgroundTracking(); return; }
    const position = data.locations.reduce((a, b) => a.timestamp > b.timestamp ? a : b);
    const age = Date.now() - position.timestamp, c = position.coords;
    if (age < -30000 || age > 15000 || c.accuracy == null || !Number.isFinite(c.accuracy) || c.accuracy < 0 || c.accuracy > 100 || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180) return;
    const timer = setTimeout(lease.cancel, 20000);
    try {
      const path = `/v1/deliveries/${encodeURIComponent(session.delivery)}`;
      const options = { credentials: 'omit' as const, headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' }, signal: lease.signal };
      let active = await fetch(base + path, options);
      if (!lease.current()) return;
      if (active.status === 401 && raw === await SecureStore.getItemAsync(storageKey)) {
        const refreshed = await refreshNativeSession();
        if (!lease.current()) return;
        if (refreshed.user.id !== session.owner || refreshed.user.role !== 'VOLUNTEER' || raw !== await SecureStore.getItemAsync(storageKey)) { await stopBackgroundTracking(); return; }
        session.token = refreshed.accessToken;
        await SecureStore.setItemAsync(storageKey, JSON.stringify({ ...session, version: 2 }));
        if (!lease.current()) return;
        options.headers.Authorization = `Bearer ${session.token}`;
        active = await fetch(base + path, options);
      }
      if (!lease.current()) return;
      if ([401,403,404].includes(active.status)) { await stopBackgroundTracking(); return; }
      if (!active.ok) return;
      const result = await active.json();
      if (!lease.current()) return;
      if (!['ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'].includes(result.data?.status)) { await stopBackgroundTracking(); return; }
      // Recheck the stored owner/session after asynchronous reads (logout or account switch).
      const current = await SecureStore.getItemAsync(storageKey);
      if (!lease.current() || isForeground() || !current || JSON.parse(current).owner !== session.owner || JSON.parse(current).delivery !== session.delivery) return;
      const payload = JSON.stringify({ lat:c.latitude, lng:c.longitude, accuracyM:c.accuracy, capturedAt:new Date(position.timestamp).toISOString(), consent:true });
      let response = await fetch(base + path + '/location', { ...options, method: 'POST', body: payload });
      if (!lease.current()) return;
      if (response.status === 409) {
        const delay = gpsTimestampRetryDelay(position.timestamp, response.headers.get('date'), Date.now());
        if (delay != null) {
          await new Promise(resolve => setTimeout(resolve, delay));
          if (await SecureStore.getItemAsync(storageKey) !== current || !lease.current() || isForeground()) return;
          response = await fetch(base + path + '/location', { ...options, method: 'POST', body: payload });
        }
      }
      if (__DEV__ && !response.ok) console.warn('[FoodGuard GPS] Background upload HTTP', response.status);
      if (lease.current() && [401,403,404].includes(response.status)) await stopBackgroundTracking();
    } finally { clearTimeout(timer); }
  } catch (failure) {
    if (lease.current() && [401, 403].includes((failure as { status?: number })?.status ?? 0)) await stopBackgroundTracking();
    else if (__DEV__) console.warn('[FoodGuard GPS] Background tracking could not connect.');
  }
  finally { lease.finish(); working = false; }
});
