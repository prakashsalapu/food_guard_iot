import { DeliveryMarker } from '@/components/foodguard/DeliveryMarker';
import { foodDate } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { router, useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import MapView, { Polyline } from 'react-native-maps';
import { NativeApiError, useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { useRealtime } from '@/lib/realtime';
import { createLocationFollow, newerLocation, parseLiveLocation, trackingSnapshot, type LiveLocation } from '@/lib/live-location';
import { useVolunteerNavigationLocation } from '@/lib/volunteer-gps';
import { navigationLocation } from '@/lib/live-location';
import { freshRouteLocation, parseRoadRoute, routeArrival, trackingLocationLive, type RoadRoute } from '@/lib/road-route';
import { Action, Panel, s } from '@/components/foodguard/DonorUI';
import { createNavigationController, navigationDestination, navigationInitialLocation } from '@/lib/navigation-controller';
import { speakNavigation, stopNavigationVoice } from '@/lib/navigation-voice';
import * as SecureStore from 'expo-secure-store';

type MapDelivery = { id: string; status: string; progressStatus?: string; pickupLat?: number; pickupLng?: number; dropoffLat?: number; dropoffLng?: number };
export type DeliveryMapStatus = { live: boolean; denied: boolean; route: RoadRoute | null; arrival: number | null; remainingM?: number; remainingSeconds?: number };
export function DeliveryMap({ path, delivery, hideTitle = false, compact = false, fill = false, bottomInset = 0, sharingStatus, onStatus, onExit }: { path: string; delivery: MapDelivery; hideTitle?: boolean; compact?: boolean; fill?: boolean; bottomInset?: number; sharingStatus?: string; onStatus?: (status: DeliveryMapStatus) => void; onExit?: () => void }) {
  const { request, user } = useAuth();
  const { dark } = useFoodguardAppearance();
  const socket = useRealtime();
  const [cachedPoint, setPoint] = useState<LiveLocation | null>(null);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [revision, setRevision] = useState(0);
  const [cachedRoute, setRoute] = useState<RoadRoute | null>(null);
  const localFix = useVolunteerNavigationLocation();
  const { enabled, point: sharedPoint, route } = trackingSnapshot(delivery.status, denied, cachedPoint, cachedRoute);
  const point = enabled ? navigationLocation(sharedPoint, localFix, user?.role === 'VOLUNTEER' ? user.id : undefined, delivery.id, !denied) : null;
  const usingLocal = !!point && point.id.startsWith('local:');
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { if (usingLocal) { const timer = setTimeout(() => setClock(Date.now()), 0); return () => clearTimeout(timer); } }, [usingLocal, point?.capturedAt]);
  const mapRef = useRef<MapView>(null);
  const follow = useRef(createLocationFollow());
  const routeAttempt = useRef({ scope: '', at: 0 });
  const controller = useRef(createNavigationController());
  const [navigationState, setNavigation] = useState<{ scope: string; value: ReturnType<ReturnType<typeof createNavigationController>['update']> }>();
  const [voice, setVoice] = useState(false);
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const [routeError, setRouteError] = useState('');
  const destination = navigationDestination(delivery.status);
  const navigationScope = delivery.id + destination;
  const isVolunteer = user?.role === 'VOLUNTEER';
  useEffect(() => { let active = true; void SecureStore.getItemAsync('foodguard.navigation.voice.v1').then(value => { if (active) setVoice(value === 'true'); }).catch(() => {}); return () => { active = false; void stopNavigationVoice(); }; }, []);
  useEffect(() => {
    const now = Math.max(clock, Date.now());
    const deadlines = [route && Date.parse(route.calculatedAt) + 60000, route && Date.parse(route.locationCapturedAt) + 55000, point && Date.parse(point.capturedAt) + 55000].filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > now);
    if (!deadlines.length) return;
    const expiry = Math.min(...deadlines);
    const timer = setTimeout(() => setClock(Date.now()), Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [route, point, clock]);
  useFocusEffect(useCallback(() => {
    void revision;
    if (!enabled) { setPoint(null); setRoute(null); setError(''); return; }
    let active = true;
    const controller = new AbortController();
    let pending = false;
    let authorized = false;
    let routePending = false;
    let lastTelemetryAt = 0;
    let lastReadAt = 0;
    let blockedFix = '';
    const loadRoute = async (fix: LiveLocation) => {
      const now = Date.now();
      const custody = delivery.status === 'ASSIGNED' ? destination === 'pickup' : ['PICKED_UP', 'IN_TRANSIT'].includes(delivery.status);
      const scope = JSON.stringify([user?.id, path, destination]);
      if (!authorized || !custody || routePending || !freshRouteLocation(fix, now) || fix.capturedAt === blockedFix || (routeAttempt.current.scope === scope && now - routeAttempt.current.at < 60000)) return;
      routePending = true; routeAttempt.current = { scope, at: now };
      try {
        const result = await request<{ data: unknown }>(path + '/route?language=en-IN', { signal: controller.signal });
        if (!active || !authorized) return;
        const parsed = parseRoadRoute(result.data, destination, fix.capturedAt);
        if (!parsed) throw new Error('Route response unavailable.');
        void stopNavigationVoice(); setRoute(parsed); setRouteError(''); setClock(Date.now());
      } catch (e) {
        if (!active) return;
        setRouteError('Route refresh unavailable. Previous route may be outdated.');
        if (e instanceof NativeApiError && [401, 403, 404].includes(e.status)) { authorized = false; setPoint(null); setRoute(null); setDenied(true); }
        if (e instanceof NativeApiError && e.status === 409) blockedFix = fix.capturedAt;
      } finally { routePending = false; }
    };
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await request<{ data: unknown }>(path + '/location', { signal: controller.signal });
        if (!active) return;
        if (result.data === null) { setPoint(null); setRoute(null); }
        else { const parsed = parseLiveLocation(result.data); if (!parsed) throw new Error('Location response unavailable.'); if (__DEV__) console.info('[FoodGuard GPS] Tracking read', { accuracyM: parsed.accuracyM, ageMs: Date.now() - Date.parse(parsed.capturedAt), stale: parsed.stale }); setPoint(previous => newerLocation(previous, parsed)); setClock(Date.now()); authorized = true; void loadRoute(parsed); }
        authorized = true; lastReadAt = Date.now(); setError(''); setDenied(false);
      } catch (e) {
        if (!active) return;
        if (e instanceof NativeApiError && [401, 403, 404].includes(e.status)) { authorized = false; setPoint(null); setRoute(null); setDenied(true); }
        setError(e instanceof Error ? e.message : 'Location unavailable.');
      } finally { pending = false; }
    };
    const join = () => {
      socket?.emit('join-delivery', delivery.id, (result: { ok?: boolean; status?: number }) => {
        if (!active) return;
        if (!result?.ok && [401, 403, 404].includes(result?.status ?? 0)) { authorized = false; setPoint(null); setRoute(null); setDenied(true); setError('Location access unavailable.'); }
        else if (result?.ok && Date.now() - Math.max(lastTelemetryAt, lastReadAt) >= 15000) void refresh();
      });
    };
    const update = (event: { deliveryId?: string; ownerId?: string; data?: { location?: unknown } }) => {
      if (!active || !authorized || event.deliveryId !== delivery.id || event.ownerId !== user?.id) return;
      const incoming = parseLiveLocation(event.data?.location);
      if (incoming) lastTelemetryAt = Date.now();
      if (incoming) { if (__DEV__) console.info('[FoodGuard GPS] Tracking event', { accuracyM: incoming.accuracyM, ageMs: Date.now() - Date.parse(incoming.capturedAt), stale: incoming.stale }); setPoint(previous => newerLocation(previous, incoming)); setClock(Date.now()); setError(''); setDenied(false); void loadRoute(incoming); }
      else void refresh();
    };
    void refresh();
    const recovery = setInterval(() => { if (AppState.currentState === 'active' && (!socket?.connected || Date.now() - lastTelemetryAt >= 15000)) void refresh(); }, 15000);
    const resumed = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const routeUpdated = (event: { deliveryId?: string }) => { if (event.deliveryId === delivery.id) void refresh(); };
    socket?.on('connect', join);
    socket?.on('route-updated', routeUpdated);
    socket?.on('location-updated', update);
    if (socket?.connected) join();
    return () => { active = false; controller.abort(); clearInterval(recovery); resumed.remove(); socket?.off('route-updated', routeUpdated); socket?.off('connect', join); socket?.off('location-updated', update); };
  }, [path, delivery.id, delivery.status, destination, request, socket, user?.id, revision, enabled]));
  const start = navigationInitialLocation(delivery.status, point, delivery);
  const initial = start ? { latitude: start.lat, longitude: start.lng } : null;
  const visibleRoute = route?.destination === destination && !denied ? route : null;
  const live = trackingLocationLive(point, denied, clock);
  const navigation = live && delivery.status !== 'HOLD' && navigationState?.scope === navigationScope ? navigationState.value : undefined;
  const remainingM = navigation && !navigation.offRoute ? navigation.remainingM : undefined;
  const arrival = delivery.status !== 'HOLD' && live && !navigation?.offRoute ? routeArrival(visibleRoute, clock, navigation?.seconds) : null;
  useEffect(() => {
    if (!live || !visibleRoute || !point || delivery.status === 'HOLD') { void stopNavigationVoice(); return; }
    const timer = setTimeout(() => {
      const next = controller.current.update(visibleRoute, point, Date.now(), voice && isVolunteer);
      if (!next) return;
      setNavigation({ scope: navigationScope, value: next });
      if (next.reroute) { void stopNavigationVoice(); setRevision(value => value + 1); }
      else if (voice && isVolunteer && next.announcement) void speakNavigation(next.announcement).then(ok => setVoiceUnavailable(!ok));
    }, 0);
    return () => clearTimeout(timer);
  }, [live, visibleRoute, point, delivery.status, voice, isVolunteer, navigationScope]);
  useEffect(() => { controller.current.reset(); void stopNavigationVoice(); }, [delivery.id, destination]);
  useFocusEffect(useCallback(() => () => { void stopNavigationVoice(); }, []));
  useEffect(() => {
    const state = AppState.addEventListener('change', value => { if (value !== 'active') void stopNavigationVoice(); });
    return () => state.remove();
  }, []);
  const latitude = point?.lat, longitude = point?.lng;
  useEffect(() => {
    if (compact && live && latitude != null && longitude != null && follow.current.following) {
      mapRef.current?.animateCamera({ center: { latitude, longitude }, ...(isVolunteer && navigation?.heading != null ? { heading: navigation.heading, pitch: 40, zoom: navigation.speed > 12 ? 16 : 17 } : {}) }, { duration: 500 });
    }
  }, [compact, live, latitude, longitude, isVolunteer, navigation?.heading, navigation?.speed]);
  useEffect(() => { onStatus?.({ live, denied, route: visibleRoute, arrival, remainingM, remainingSeconds: navigation && !navigation.offRoute ? navigation.seconds : undefined }); }, [onStatus, live, denied, visibleRoute, arrival, remainingM, navigation]);
  if (compact) return <View style={fill ? { flex: 1 } : { gap: 8 }}>
    {isVolunteer && !fill && <View accessibilityLiveRegion="polite"><Text style={s.heading}>{navigation?.offRoute ? 'Off route; recalculating when available' : navigation?.step?.instruction || 'Navigation instructions unavailable'}</Text>{navigation && <Text style={s.copy}>{navigation.stepDistance != null ? `${Math.round(navigation.stepDistance)} m to manoeuvre · ` : ''}Approximate remaining route: {Math.round(navigation.remainingM)} m · {Math.ceil(navigation.seconds / 60)} min</Text>}<Action title={voice ? 'Mute navigation voice' : 'Enable navigation voice'} onPress={() => { const next = !voice; setVoice(next); if (!next) void stopNavigationVoice(); void SecureStore.setItemAsync('foodguard.navigation.voice.v1', String(next)).catch(() => {}); }} />{voiceUnavailable && voice && <Text style={s.copy}>Voice service unavailable. Follow the map instructions.</Text>}</View>}
    <View style={{ ...(fill ? { flex: 1 } : { height: 280, borderRadius: 16 }), overflow: 'hidden', backgroundColor: '#252a25' }}>{!denied && initial ? <><MapView ref={mapRef} mapPadding={fill ? { top: 0, right: 0, bottom: bottomInset, left: 0 } : undefined} onPanDrag={() => follow.current.explore()} userInterfaceStyle={dark ? 'dark' : 'light'} style={{ flex: 1 }} initialRegion={{ ...initial, latitudeDelta: 0.05, longitudeDelta: 0.05 }}>{navigation && navigation.connectorLine.length > 1 && <Polyline key="gps-connector" coordinates={navigation.connectorLine.map(p => ({ latitude: p.lat, longitude: p.lng }))} strokeWidth={2} strokeColor="#1BEFF1" lineDashPattern={[6, 4]} />}{(navigation && !navigation.offRoute ? [navigation.remainingLine] : visibleRoute?.lines)?.map((line, index) => line.length > 1 ? <Polyline key={index} coordinates={line.map(p => ({ latitude: p.lat, longitude: p.lng }))} strokeWidth={4} strokeColor="#1BEFF1" /> : null)}{point && <DeliveryMarker kind="volunteer" heading={navigation?.heading} coordinate={{ latitude: point.lat, longitude: point.lng }} title={live ? "Volunteer - Live GPS" : "Volunteer - Stale GPS"} stale={!live} />}{destination === 'pickup' && delivery.pickupLat != null && delivery.pickupLng != null && <DeliveryMarker kind="pickup" coordinate={{ latitude: delivery.pickupLat, longitude: delivery.pickupLng }} title="Pickup" />}{destination === 'dropoff' && delivery.dropoffLat != null && delivery.dropoffLng != null && <DeliveryMarker kind="dropoff" coordinate={{ latitude: delivery.dropoffLat, longitude: delivery.dropoffLng }} title="Destination" />}</MapView>{fill && <><View accessibilityLiveRegion="polite" style={{ position: 'absolute', top: 10, left: 12, right: 12, borderRadius: 14, backgroundColor: dark ? '#202329' : '#ffffff', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Pressable accessibilityRole="button" accessibilityLabel="Exit full screen" onPress={onExit} style={{ minWidth: 58, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Feather name="minimize-2" size={20} color={dark ? '#F2F2F3' : '#172b20'} /><Text style={{ fontSize: 10, color: dark ? '#F2F2F3' : '#172b20' }}>Exit full screen</Text></Pressable><Feather name={navigation?.step?.maneuver?.includes('left') ? 'corner-up-left' : navigation?.step?.maneuver?.includes('right') ? 'corner-up-right' : 'arrow-up'} size={26} color="#58C5A3" /><View style={{ flex: 1 }}><Text style={{ fontFamily: 'Jakarta-Bold', fontSize: 20, color: dark ? '#F2F2F3' : '#172b20' }}>{navigation?.stepDistance != null ? navigation.stepDistance < 1000 ? `${Math.round(navigation.stepDistance)} m` : `${(navigation.stepDistance / 1000).toFixed(1)} km` : 'Navigation'}</Text><Text numberOfLines={2} style={{ fontSize: 13, color: dark ? '#F2F2F3' : '#172b20' }}>{navigation?.offRoute ? 'Off route; recalculating when available' : navigation?.step?.instruction || 'Waiting for route instructions'}</Text><Text style={{ fontSize: 11, color: live ? '#58C5A3' : '#d97732' }}>{live ? 'Live GPS' : 'GPS unavailable'}</Text>{!!sharingStatus && sharingStatus !== 'Live GPS' && <Text numberOfLines={1} style={{ fontSize: 11, color: '#d97732' }}>Sharing: {sharingStatus}</Text>}{!!error && <Text numberOfLines={1} style={{ fontSize: 11, color: '#d97732' }}>Tracking connection unavailable</Text>}{!!routeError && <Text numberOfLines={1} style={{ fontSize: 11, color: '#d97732' }}>{routeError}</Text>}</View></View><Pressable accessibilityRole="button" accessibilityLabel={voice ? 'Mute navigation voice' : 'Enable navigation voice'} onPress={() => { const next = !voice; setVoice(next); if (!next) void stopNavigationVoice(); void SecureStore.setItemAsync('foodguard.navigation.voice.v1', String(next)).catch(() => {}); }} style={{ position: 'absolute', top: 150, right: 12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: dark ? '#202329' : '#fff' }}><Feather name={voice ? 'volume-2' : 'volume-x'} size={19} color={dark ? '#F2F2F3' : '#52665a'} /></Pressable>{voiceUnavailable && voice && <Text accessibilityRole="alert" style={{ position: 'absolute', top: 200, left: 12, color: '#d97732', backgroundColor: dark ? '#202329' : '#fff' }}>Voice unavailable</Text>}</>}<Pressable accessibilityRole="button" accessibilityLabel="Recenter on live location" accessibilityState={{ disabled: !live }} disabled={!live} onPress={() => { if (live && point) { follow.current.recenter(); mapRef.current?.animateCamera({ center: { latitude: point.lat, longitude: point.lng } }, { duration: 500 }); } }} style={{ position: 'absolute', top: fill ? 202 : 12, right: 12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#f4f6f4' }}><Feather name="crosshair" size={19} color="#52665a" /></Pressable></> : <View style={{ padding: 18, gap: 12 }}><Pressable accessibilityRole="button" accessibilityLabel={fill ? "Exit full screen" : "Back to tasks"} onPress={fill ? onExit : () => router.canGoBack() ? router.back() : router.replace('/volunteer/tasks')}><Text style={s.heading}>{fill ? "Exit full screen" : "Back"}</Text></Pressable><Text style={s.copy}>{denied ? 'Location access unavailable.' : 'Delivery locations are unavailable.'}</Text></View>}</View>
    {!fill && !!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {!fill && !!routeError && <Text accessibilityRole="alert" style={s.copy}>{routeError}</Text>}
    {!fill && point && !denied && <Text style={s.copy}>Last location: {foodDate(point.capturedAt)} · {live ? (usingLocal && error ? 'Device GPS ? location not shared' : 'Live GPS') : error ? 'Connection unavailable' : 'GPS stale'}</Text>}
  </View>;
  return <Panel title={hideTitle ? undefined : 'Delivery tracking'}>{!!error && <Text style={s.error}>{error}</Text>}{!denied && initial ? <MapView userInterfaceStyle={dark ? 'dark' : 'light'} style={{ height: 260, width: '100%', borderRadius: 12 }} initialRegion={{ ...initial, latitudeDelta: 0.05, longitudeDelta: 0.05 }}>{navigation && navigation.connectorLine.length > 1 && <Polyline key="gps-connector" coordinates={navigation.connectorLine.map(p => ({ latitude: p.lat, longitude: p.lng }))} strokeWidth={2} strokeColor="#1BEFF1" lineDashPattern={[6, 4]} />}{(navigation && !navigation.offRoute ? [navigation.remainingLine] : visibleRoute?.lines)?.map((line, index) => line.length > 1 ? <Polyline key={index} coordinates={line.map(p => ({ latitude: p.lat, longitude: p.lng }))} strokeWidth={4} strokeColor="#1BEFF1" /> : null)}{point && <DeliveryMarker kind="volunteer" heading={navigation?.heading} coordinate={{ latitude: point.lat, longitude: point.lng }} title={live ? "Volunteer - Live GPS" : "Volunteer - Stale GPS"} stale={!live} />}{destination === 'pickup' && delivery.pickupLat != null && delivery.pickupLng != null && <DeliveryMarker kind="pickup" coordinate={{ latitude: delivery.pickupLat, longitude: delivery.pickupLng }} title="Pickup" />}{destination === 'dropoff' && delivery.dropoffLat != null && delivery.dropoffLng != null && <DeliveryMarker kind="dropoff" coordinate={{ latitude: delivery.dropoffLat, longitude: delivery.dropoffLng }} title="Destination" />}</MapView> : <Text style={s.copy}>Delivery locations are unavailable.</Text>}{point && !denied && <Text style={s.copy}>Last location: {foodDate(point.capturedAt)}{!freshRouteLocation(point, clock) ? ' · GPS unavailable' : ''}</Text>}{visibleRoute && <><Text style={s.copy}>{arrival ? 'Live GPS route' : 'Last calculated GPS route'} · {((remainingM ?? visibleRoute.distanceM) / 1000).toFixed(1)} km · {Math.ceil((navigation?.seconds ?? visibleRoute.durationSeconds) / 60)} min{arrival ? ' · Arrives ' + new Date(arrival).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ' (stale)'}</Text><Text style={s.copy}>Google Maps. Traffic and stops may change arrival time.</Text></>}<Action title="Refresh location" onPress={() => setRevision(value => value + 1)} /></Panel>;
}
