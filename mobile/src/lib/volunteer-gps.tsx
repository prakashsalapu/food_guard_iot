import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { Alert } from '@/components/foodguard/ThemedAlert';
import * as Location from 'expo-location';
import { NativeApiError, useAuth } from './auth';
import { useRealtime } from './realtime';
import { completedDeliveryEvent, gpsLiveStatusDuration, gpsTimestampRetryDelay, gpsUploadCooldown, isActiveVolunteerDelivery, navigationDeviceFix, shouldRetryGpsUpload, stableDeliveryAssignment, withLocationDeadline, type LocalNavigationLocation } from './live-location';
import { startBackgroundTracking, stopBackgroundTracking } from './background-location';

const Context = createContext('GPS unavailable');
const LocalNavigationContext = createContext<LocalNavigationLocation | null>(null);
export const useVolunteerNavigationLocation = () => useContext(LocalNavigationContext);
const CompletionContext = createContext<(id: string, terminal?: boolean) => void>(() => {});
export const useCompleteVolunteerDelivery = () => useContext(CompletionContext);
export const useVolunteerGPS = () => useContext(Context);
export function VolunteerGPSProvider({ children }: PropsWithChildren) {
  const { user, request, getAccessToken } = useAuth();
  const socket = useRealtime();
  const completed = useRef(new Set<string>());
  const stopForeground = useRef<(() => void) | undefined>(undefined);
  const currentId = useRef<string | undefined>(undefined);
  const [assignment, setAssignment] = useState<{ owner: string; id: string }>();
  const [message, setMessage] = useState('GPS unavailable');
  const [foregroundReady, setForegroundReady] = useState(false);
  const [localFix, setLocalFix] = useState<LocalNavigationLocation | null>(null);
  const userId = user?.role === 'VOLUNTEER' ? user.id : undefined;
  const id = assignment?.owner === userId ? assignment?.id : undefined;
  const complete = useCallback((deliveryId: string, terminal = true) => {
    if (!userId) return;
    if (terminal) completed.current.add(userId + ':' + deliveryId);
    setLocalFix(previous => previous?.owner === userId && previous.deliveryId === deliveryId ? null : previous);
    if (currentId.current === deliveryId) setMessage('GPS stopped');
    if (currentId.current === deliveryId) { stopForeground.current?.(); void stopBackgroundTracking().catch(() => {}); }
    setAssignment(previous => previous?.id === deliveryId ? undefined : previous);
  }, [userId]);
  useEffect(() => { currentId.current = id; }, [id]);
  useEffect(() => {
    if (!userId) return;
    let active = true, pending = false, queued = false, version = 0;
    const load = async () => {
      if (pending) { queued = true; return; } pending = true; const started = version;
      try { const result = await request<{ data: { id: string; status: string }[] }>('/v1/deliveries?view=active&limit=1'); const selected = result.data.find(row => isActiveVolunteerDelivery(row.status) && !completed.current.has(userId + ':' + row.id)); if (active && started === version) { setAssignment(previous => stableDeliveryAssignment(previous, userId, selected?.id)); if (!selected) setLocalFix(null); } }
      catch (e) { if (active && started === version && e instanceof NativeApiError && [401, 403, 404].includes(e.status)) setAssignment(undefined); }
      finally { pending = false; if (active && queued) { queued = false; void load(); } }
    };
    const update = (event?: { ownerId?: string; deliveryId?: string; data?: { status?: string } }) => { version++; const finished = completedDeliveryEvent(event, userId); if (finished) complete(finished, !['AWAITING_CLAIM', 'RELEASED'].includes(event?.data?.status ?? '')); void load(); };
    void load(); const timer = setInterval(() => { if (AppState.currentState === 'active' && !socket?.connected) update(); }, 15000);
    const resumed = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    socket?.on('delivery-updated', update); socket?.on('connect', update);
    return () => { active = false; clearInterval(timer); resumed.remove(); socket?.off('delivery-updated', update); socket?.off('connect', update); };
  }, [userId, request, socket, complete]);
  useEffect(() => {
    if (!id || !userId || !foregroundReady) { void stopBackgroundTracking().catch(() => {}); return; }
    let active = true, asked = false;
    const configure = async () => {
      // Android forbids starting a location foreground service from the background.
      if (!active || AppState.currentState !== 'active') return;
      const foreground = await Location.getForegroundPermissionsAsync();
      if (!active || foreground.status !== 'granted') return;
      const background = await Location.getBackgroundPermissionsAsync();
      if (background.status !== 'granted' && (asked || !background.canAskAgain || AppState.currentState !== 'active')) return;
      asked = true;
      if (background.status !== 'granted') {
        const continueTracking = await new Promise<boolean>(resolve => Alert.alert('Background delivery tracking', 'To share your active delivery location while the screen is locked, choose Allow all the time in Android location settings. Sharing stops when your delivery ends.', [{ text: 'Not now', style: 'cancel', onPress: () => resolve(false) }, { text: 'Continue', onPress: () => resolve(true) }], { cancelable: false }));
        if (!continueTracking || !active || AppState.currentState !== 'active') return;
      }
      const permission = background.status === 'granted' ? background : await Location.requestBackgroundPermissionsAsync();
      const token = getAccessToken();
      if (active && !completed.current.has(userId + ':' + id) && permission.status === 'granted' && token) await startBackgroundTracking({ owner:userId, delivery:id, token });
    };
    const timer = setInterval(() => { void configure().catch(() => {}); }, 30000);
    const resumed = AppState.addEventListener('change', state => { if (state === 'active') void configure().catch(() => {}); });
    void configure().catch(() => {});
    return () => { active = false; clearInterval(timer); resumed.remove(); void stopBackgroundTracking().catch(() => {}); };
  }, [id, userId, getAccessToken, foregroundReady]);
  useEffect(() => {
    if (!id || !userId) return;
    let live = true, pending = false, lastAttempt = 0, lastFix = 0, cooldown = 4000;
    let watcher: Location.LocationSubscription | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let statusTimer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const publishLocal = (position: Location.LocationObject) => {
      const point = navigationDeviceFix(position);
      if (live && AppState.currentState === 'active' && point) setLocalFix(previous => previous?.owner === userId && previous.deliveryId === id && Date.parse(previous.point.capturedAt) >= position.timestamp ? previous : { owner: userId, deliveryId: id, point });
    };
    const upload = (position: Location.LocationObject, attempt = 0) => {
      const c = position.coords, age = Date.now() - position.timestamp;
      if (__DEV__) console.info('[FoodGuard GPS] Fix', { accuracyM: c.accuracy, ageMs: age, capturedAt: position.timestamp });
      if (!live || AppState.currentState !== 'active' || pending || !Number.isFinite(age) || age > 15000 || age < -30000 || position.timestamp <= lastFix || !Number.isFinite(c.latitude) || Math.abs(c.latitude) > 90 || !Number.isFinite(c.longitude) || Math.abs(c.longitude) > 180 || c.accuracy == null || !Number.isFinite(c.accuracy) || c.accuracy < 0 || c.accuracy > 100) return;
      pending = true; lastAttempt = Date.now();
      void request('/v1/deliveries/' + encodeURIComponent(id) + '/location', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: c.latitude, lng: c.longitude, accuracyM: c.accuracy, capturedAt: new Date(position.timestamp).toISOString(), consent: true }) }).then(() => {
        if (live) {
          lastFix = Math.max(lastFix, position.timestamp); cooldown = gpsUploadCooldown(undefined);
          if (__DEV__) console.info('[FoodGuard GPS] Upload accepted', { capturedAt: position.timestamp });
          if (statusTimer) clearTimeout(statusTimer);
          const duration = gpsLiveStatusDuration(position.timestamp, c.accuracy!, Date.now());
          setMessage(duration ? 'Live GPS' : 'GPS unavailable');
          if (duration) statusTimer = setTimeout(() => { if (live) setMessage(current => current === 'Live GPS' ? 'GPS unavailable' : current); }, duration);
        }
      }).catch(e => {
        if (!live) return;
        cooldown = gpsUploadCooldown(e instanceof NativeApiError ? e.status : undefined);
        const clockDelay = e instanceof NativeApiError && e.status === 409 && e.message === 'Location timestamp is outside custody or already recorded.' && attempt === 0 ? gpsTimestampRetryDelay(position.timestamp, e.serverDate, Date.now()) : null;
        if (e instanceof NativeApiError && [401, 403, 404].includes(e.status)) setAssignment(undefined);
        else if (clockDelay != null) retryTimer = setTimeout(() => upload(position, attempt + 1), clockDelay);
        else if (shouldRetryGpsUpload(e instanceof NativeApiError ? e.status : undefined, attempt, Date.now() - position.timestamp)) retryTimer = setTimeout(() => upload(position, attempt + 1), 4000);
        setMessage(clockDelay != null ? 'Checking GPS timing…' : e instanceof NativeApiError && e.status === 409
          ? 'Location was not accepted. Check your device time and try again with a fresh GPS fix.'
          : e instanceof Error ? e.message : 'GPS upload failed.');
      }).finally(() => { pending = false; });
    };
    let acquiring = false;
    const acquire = async () => {
      if (acquiring || !live) return;
      acquiring = true;
      try { const position = await withLocationDeadline(() => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })); if (live) { publishLocal(position); upload(position); } }
      catch { if (live) setMessage('Unable to get a precise GPS fix. Turn on location services and try again.'); }
      finally { acquiring = false; }
    };
    const start = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!live) return;
        if (permission.status !== 'granted') { setForegroundReady(false); throw new Error('Allow precise location in Android settings to share your delivery progress.'); }
        setForegroundReady(true);
        setMessage('Acquiring GPS...');
        watcher = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 0 }, position => {
          publishLocal(position);
          if (Date.now() - lastAttempt < cooldown || pending) return;
          if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined; }
          upload(position);
        });
        if (!live) watcher.remove();
        else void acquire();
      } catch (e) { if (live) setMessage(e instanceof Error ? e.message : 'GPS unavailable.'); }
    };
    const state = AppState.addEventListener('change', value => { if (value === 'active') void acquire(); });
    void start();
    const stop = () => { live = false; controller.abort(); state.remove(); if (retryTimer) clearTimeout(retryTimer); if (statusTimer) clearTimeout(statusTimer); watcher?.remove(); };
    stopForeground.current = stop;
    return () => { stop(); if (stopForeground.current === stop) stopForeground.current = undefined; };
  }, [id, userId, request]);
  return <LocalNavigationContext.Provider value={id && userId && localFix?.owner === userId && localFix.deliveryId === id ? localFix : null}><CompletionContext.Provider value={complete}><Context.Provider value={id && userId ? message : 'GPS unavailable'}>{children}</Context.Provider></CompletionContext.Provider></LocalNavigationContext.Provider>;
}
