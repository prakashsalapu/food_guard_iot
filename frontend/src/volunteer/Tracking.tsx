import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { LocateFixed, Navigation } from 'lucide-react';
import { Button, Skeleton } from '../components/ui/foundation';
import { localTime, type Point } from '../food/api';
import type { MapProps } from '../food/MapCanvas';
import { Failure } from '../food/shared';
import { navigationLink } from '../deliveries/links';
import { useVolunteerGPS } from './VolunteerGPS';
import { deliveryApi, keys } from './api';
import { advanceOffRoute, routeProgress } from './navigation';
import { RouteEstimate, useRoadRoute, useTrackingClock, isFreshLocation } from '../deliveries/roadRoute';

const MapCanvas = lazy(() => import('../food/MapCanvas'));
export function Tracking({
  id,
  pickup,
  destination,
  allowed,
  deliveryStatus,
  routePhase,
  journeyPanel,
  navigationNotice,
}: {
  id: string;
  pickup?: Point;
  destination?: Point;
  allowed: boolean;
  deliveryStatus?: string;
  pickupAt?: string | null;
  routePhase: 'pickup' | 'dropoff';
  journeyPanel?: ReactNode | ((diagnostics: ReactNode, trackingLive: boolean) => ReactNode);
  navigationNotice?: ReactNode;
  arrived?: boolean;
}) {
  const queryClient = useQueryClient();
  const gps = useVolunteerGPS();
  const state = gps.id === id ? gps : undefined;
  const consent = true;
  const activeTracking = deliveryStatus ? ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(deliveryStatus) : allowed;
  const [mapsNotice, setMapsNotice] = useState(false);
  useEffect(() => { if (!mapsNotice) return; const timer = setTimeout(() => setMapsNotice(false), 8000); return () => clearTimeout(timer); }, [mapsNotice]);
  const awaitingRecenter = useRef(false);
  const offRoute = useRef({ count: 0, lastFix: '', lastRequest: 0 });
  const routeRecovery = useRef({ fix: '', lastAttempt: 0 });
  const now = useTrackingClock();
  const [recenterRequest, setRecenterRequest] = useState(0);
  const [recenterPoint, setRecenterPoint] = useState<Point>();
  const [locateMessage, setLocateMessage] = useState('');
  const locateVersion = useRef(0);
  const locateWatch = useRef<number | undefined>(undefined);
  const locateTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function stopLocating() {
    if (locateWatch.current !== undefined) navigator.geolocation?.clearWatch(locateWatch.current);
    clearTimeout(locateTimer.current);
    locateWatch.current = undefined; locateTimer.current = undefined;
  }
  useEffect(() => () => { locateVersion.current++; stopLocating(); }, []);
  function recenter() {
    if (state?.id === id) {
      if (currentFresh && state.point && (state.accuracyM ?? Infinity) <= 50) { setRecenterPoint(state.point); setRecenterRequest(value => value + 1); }
      else { awaitingRecenter.current = true; setLocateMessage('Waiting for an accurate GPS fix.'); }
      return;
    }
    if (!navigator.geolocation?.getCurrentPosition) { setLocateMessage('Location is unavailable.'); return; }
    stopLocating();
    const request = ++locateVersion.current;
    let waiting = false;
    let accuracy: number | undefined;
    setLocateMessage('Finding your current location…');
    const fail = (error: GeolocationPositionError) => {
      if (request !== locateVersion.current) return;
      if (waiting && error.code !== 1) return;
      ++locateVersion.current; stopLocating();
      setLocateMessage(error.code === 1 ? 'Location permission was denied.' : error.code === 3 ? 'Location request timed out.' : 'Location is unavailable.');
    };
    const receive = (position: GeolocationPosition) => {
      if (request !== locateVersion.current) return;
      const { latitude, longitude, accuracy: metres } = position.coords;
      const age = Date.now() - position.timestamp;
      const valid = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && Number.isFinite(metres) && metres >= 0 && Number.isFinite(age) && age >= -5000 && age <= 15000;
      if (valid && metres <= 50) {
        ++locateVersion.current; stopLocating(); setLocateMessage('');
        setRecenterPoint({ lat: latitude, lng: longitude }); setRecenterRequest(value => value + 1);
        return;
      }
      if (valid) accuracy = metres;
      setLocateMessage(valid ? `GPS accuracy about ${Math.round(metres)} metres. Waiting for a more precise location…` : 'Waiting for a fresh GPS location…');
      if (!waiting && navigator.geolocation.watchPosition) {
        waiting = true;
        locateTimer.current = setTimeout(() => {
          if (request !== locateVersion.current) return;
          ++locateVersion.current; stopLocating();
          setLocateMessage(accuracy !== undefined ? `GPS accuracy is about ${Math.round(accuracy)} metres. Enable precise location and try outdoors.` : 'No fresh GPS location was available. Check location settings and try again.');
        }, 20000);
        const watch = navigator.geolocation.watchPosition(receive, fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
        if (request === locateVersion.current) locateWatch.current = watch;
        else navigator.geolocation.clearWatch(watch);
      } else if (!waiting) setLocateMessage('GPS accuracy is too low. Enable precise location and try outdoors.');
    };
    navigator.geolocation.getCurrentPosition(receive, fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
  }
  const route = useRoadRoute(id, !!pickup && !!destination, 'en-IN', false);
  const [visible, setVisible] = useState(!document.hidden);
  const [online, setOnline] = useState(navigator.onLine);
  const latest = useQuery({
    queryKey: keys.location(id),
    queryFn: () => deliveryApi.latest(id),
    enabled: activeTracking,
    refetchInterval: 15000,
  });
  const error = latest.error ?? (axios.isAxiosError(route.error) && [401, 403, 404].includes(route.error.response?.status ?? 0) ? route.error : undefined);
  const denied =
    axios.isAxiosError(error) &&
    [401, 403, 404, 409].includes(error.response?.status ?? 0);
  useEffect(() => {
    if (!consent || !activeTracking || !visible || !('wakeLock' in navigator)) return;
    let active = true;
    let lock: WakeLockSentinel | undefined;
    void navigator.wakeLock.request('screen').then(value => {
      if (!active) void value.release();
      else lock = value;
    }).catch(() => {});
    return () => { active = false; if (lock) void lock.release(); };
  }, [consent, activeTracking, visible]);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => { const update = () => setOnline(navigator.onLine); window.addEventListener('online', update); window.addEventListener('offline', update); return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); }; }, []);
  const current = activeTracking && !denied ? (consent ? (state?.point ?? latest.data ?? undefined) : (latest.data ?? undefined)) : undefined;
  const localFix = !!(consent && state?.point);
  const trackingLive = !!(consent && activeTracking && !denied && visible && online && state?.sharing && state.sent && now - Date.parse(state.sent) <= 15000 && isFreshLocation(state.sent, now) && state.capturedAt && now - Date.parse(state.capturedAt) <= 15000 && isFreshLocation(state.capturedAt, now));
  const currentFresh = !!(localFix && activeTracking && !denied && state?.capturedAt && now - Date.parse(state.capturedAt) <= 15000 && isFreshLocation(state.capturedAt, now) && !state.permissionDenied && !/Acquiring|Reconnecting/.test(state.message) && !state.message.startsWith('Location permission denied'));
  useEffect(() => {
    if (trackingLive && state?.accuracyM !== undefined && state.accuracyM <= 50) setLocateMessage(message => message.startsWith('GPS accuracy is about ') ? '' : message);
  }, [trackingLive, state?.accuracyM, state?.capturedAt]);
  useEffect(() => { if (awaitingRecenter.current && currentFresh && state?.point && (state.accuracyM ?? Infinity) <= 50) { awaitingRecenter.current = false; setRecenterPoint(state.point); setRecenterRequest(value => value + 1); setLocateMessage(''); } }, [currentFresh, state?.point, state?.accuracyM]);
  const gpsStatus = !currentFresh ? (state?.point ? 'GPS stale \u00b7 Last known position' : state?.message ?? 'GPS unavailable') : (state?.accuracyM ?? Infinity) > 50 ? 'GPS accuracy low' : 'Live GPS';
  const progress = useMemo(() => currentFresh && state?.point && state.accuracyM !== undefined && state.accuracyM <= 50 && route.data
    ? routeProgress(state.point, route.data.lines[0] ?? [], route.data.steps ?? [], route.data.durationSeconds) : undefined,
  [currentFresh, state?.point, state?.accuracyM, route.data]);
  useEffect(() => {
    if (!trackingLive || (state?.accuracyM ?? Infinity) > 50 || !state?.sent || !route.isError || route.isFetching || routeRecovery.current.fix === state.sent || Date.now() - Math.max(routeRecovery.current.lastAttempt, route.errorUpdatedAt ?? 0) < 60000) return;
    routeRecovery.current = { fix: state.sent, lastAttempt: Date.now() };
    if (import.meta.env.DEV) console.debug('[GPS] retrying route after fresh uploaded fix');
    void route.refetch();
  }, [trackingLive, state?.accuracyM, state?.sent, route.isError, route.isFetching, route.refetch, route.errorUpdatedAt]);
  useEffect(() => {
    if (!trackingLive || !state?.sent || !state.sharedPoint || !route.data || offRoute.current.lastFix === state.sent) return;
    const sharedProgress = routeProgress(state.sharedPoint, route.data.lines[0] ?? [], route.data.steps ?? [], route.data.durationSeconds);
    if (!sharedProgress) return;
    offRoute.current.lastFix = state.sent;
    const decision = advanceOffRoute(offRoute.current.count, sharedProgress.offRouteM, state.sharedAccuracyM ?? 50, offRoute.current.lastRequest, route.dataUpdatedAt ?? 0, Date.now());
    offRoute.current.count = decision.reroute && route.isFetching ? 3 : decision.count;
    if (decision.reroute && !route.isFetching) {
      offRoute.current.lastRequest = Date.now();
      void route.refetch();
    }
  }, [trackingLive, state?.sent, state?.sharedPoint, state?.sharedAccuracyM, route.data, route.isFetching, route.refetch, route.dataUpdatedAt]);
  const pickupLat = pickup?.lat, pickupLng = pickup?.lng;
  const destinationLat = destination?.lat, destinationLng = destination?.lng;
  const confidentlyOnRoute = !!(currentFresh && progress && (state?.accuracyM ?? Infinity) <= 25 && progress.offRouteM <= Math.max(8, Math.min(20, state?.accuracyM ?? 0)));
  const markerPoint = current;
  const currentLat = markerPoint?.lat, currentLng = markerPoint?.lng;
  const markerHeading = localFix ? state?.heading : undefined;
  const markers = useMemo<NonNullable<MapProps['markers']>>(() => [
    ...(pickupLat !== undefined && pickupLng !== undefined ? [{ point: { lat: pickupLat, lng: pickupLng }, kind: 'pickup' as const, label: 'Pickup', color: '#047857' }] : []),
    ...(destinationLat !== undefined && destinationLng !== undefined ? [{ point: { lat: destinationLat, lng: destinationLng }, kind: 'dropoff' as const, label: 'Destination', color: '#2563a1' }] : []),
    ...(currentLat !== undefined && currentLng !== undefined ? [{ point: { lat: currentLat, lng: currentLng }, kind: 'volunteer' as const, stale: !currentFresh || (state?.accuracyM ?? Infinity) > 50, heading: markerHeading, label: `${localFix ? 'Your location' : 'Volunteer location'} - ${currentFresh && (state?.accuracyM ?? Infinity) <= 50 ? 'Live GPS' : currentFresh ? 'GPS accuracy low' : 'Stale GPS'}`, color: '#a9431f' }] : []),
  ], [pickupLat, pickupLng, destinationLat, destinationLng, currentLat, currentLng, currentFresh, localFix, markerHeading, state?.accuracyM]);
  const visibleRoute = useMemo(() => progress && progress.offRouteM <= Math.max(45, (state?.accuracyM ?? 0) * 2) ? [progress.remainingLine] : route.data?.lines, [progress, state?.accuracyM, route.data?.lines]);
  const target = routePhase === 'pickup' ? pickup : destination;
  const origin = currentFresh && (state?.accuracyM ?? Infinity) <= 50 ? current : undefined;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform));
  const navigationAllowed = deliveryStatus ? ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(deliveryStatus) : allowed;
  const accessDenied = axios.isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0);
  const mapsUrl = navigationAllowed && !accessDenied ? navigationLink(target?.lat, target?.lng, origin, mobile ? 'two-wheeler' : 'driving') : null;
  const returning = useRef(sessionStorage.getItem('foodguard-navigation-return') === id);
  const leaving = () => { setMapsNotice(true); returning.current = true; sessionStorage.setItem('foodguard-navigation-return', id); };
  useEffect(() => {
    const restore = () => {
      if (document.hidden || !returning.current) return;
      returning.current = false; sessionStorage.removeItem('foodguard-navigation-return');
      void queryClient.invalidateQueries({ queryKey: ['private', 'volunteer'] }, { cancelRefetch: false });
      void queryClient.invalidateQueries({ queryKey: ['private', 'delivery-arrival', id] }, { cancelRefetch: false });
      void queryClient.invalidateQueries({ queryKey: ['private', 'delivery-road-route', id] }, { cancelRefetch: false });
    };
    restore();
    window.addEventListener('focus', restore); window.addEventListener('pageshow', restore); document.addEventListener('visibilitychange', restore);
    return () => { window.removeEventListener('focus', restore); window.removeEventListener('pageshow', restore); document.removeEventListener('visibilitychange', restore); };
  }, [id, queryClient]);
  const sent =
    activeTracking && !denied ? (state?.sent ?? latest.data?.capturedAt) : undefined;
  const stale =
    sent &&
    ((sent === latest.data?.capturedAt && latest.data.stale) ||
      !isFreshLocation(sent, now));
  return (
    <section className="rider-map" id="rider-map" aria-label="Delivery map and GPS status">
      <div className="rider-map-main"><div className="rider-map-canvas">
      {!!markers.length && (
        <Suspense fallback={<Skeleton label="Loading delivery map" />}>
          <MapCanvas markers={markers} routeLines={visibleRoute} routeEndpoints={{ origin: currentFresh ? current : undefined, destination: target }} viewportKey={[id, routePhase, pickup?.lat, pickup?.lng, destination?.lat, destination?.lng].join(':')} recenterRequest={recenterRequest} recenterPoint={recenterPoint} />
        </Suspense>
      )}
      {locateMessage && <div className="rider-sharing-indicator" role="status">{locateMessage}</div>}

      {!markers.length && <p role="status">Delivery locations are unavailable.</p>}
      <div className="rider-map-controls">{!!markers.length && <Button variant="secondary" className="rider-recenter" aria-label="Recenter map" title="Recenter map" onClick={recenter}><LocateFixed size={20} /></Button>}</div>
      </div>
      <div className="rider-navigation-actions"><div><span className="rider-location-status" role="status" aria-label="Location sharing"><span className={trackingLive && currentFresh ? "rider-location-dot is-active" : "rider-location-dot"} aria-hidden="true" /><strong>{trackingLive && currentFresh ? "Location Sharing Active" : "Location Sharing Unavailable"}</strong>{state?.permissionDenied && <small>Enable location permission to resume sharing.</small>}</span>{progress && <><strong>{Math.round(progress.remainingM)} m remaining</strong><span> ? {Math.ceil(progress.seconds / 60)} min</span></>}{navigationNotice}</div><div className="rider-navigation-controls">{mapsUrl && <a className="fg-button fg-button--primary rider-navigate-button" aria-label="Navigate in Google Maps" href={mapsUrl} target="_blank" rel="noopener noreferrer" onClick={leaving}><Navigation size={19} aria-hidden="true" />Navigate</a>}</div></div>
      {mapsNotice && <p className="rider-tracking-caption" role="status">Background tracking may pause in Google Maps; it resumes when you return.</p>}</div>
      {(() => { const diagnostics = <div className="rider-tracking-details">
      {route.data && <RouteEstimate route={route.data} liveAllowed={trackingLive} />}
      {route.isError && <p role="status">{route.data ? 'Route stale. Showing the last successful road route while retrying.' : 'Road route unavailable. Pickup and destination markers remain available.'}</p>}
      {!route.data && !route.isError && <p role="status">{route.isFetching ? 'Loading road route...' : 'Road route unavailable or waiting for a fresh shared location.'}</p>}
      <dl className="food-display-facts"><dt>GPS status</dt><dd role="status">{gpsStatus}</dd><dt>Location sharing</dt><dd role="status">{trackingLive ? 'Location shared' : 'Location sharing delayed'}</dd></dl>
      {consent && state?.accuracyM !== undefined && Number.isFinite(state.accuracyM) && <dl className="food-display-facts"><dt>Current GPS accuracy</dt><dd>Approximately {Math.round(state.accuracyM)} metres</dd></dl>}
      {!consent && latest.data && <dl className="food-display-facts"><dt>Last shared GPS accuracy</dt><dd>Approximately {Math.round(latest.data.accuracyM)} metres</dd></dl>}
      {((consent && state?.accuracyM !== undefined && state.accuracyM > 100) || (!consent && latest.data && latest.data.accuracyM > 100)) && <p role="status">GPS accuracy is low; the location may be imprecise.</p>}
      {sent && <dl className="food-display-facts"><dt>Last location update</dt><dd><time dateTime={sent}>{localTime(sent)}</time>{stale ? ' \u00b7 Stale' : ''}</dd></dl>}
      {import.meta.env.DEV && <details><summary>Tracking diagnostics</summary><pre>{JSON.stringify({ fixAgeMs: state?.capturedAt ? now - Date.parse(state.capturedAt) : null, sharedAgeMs: sent ? now - Date.parse(sent) : null, accuracyM: state?.accuracyM, heading: state?.heading, localFresh: currentFresh, sharedFresh: trackingLive, online, deviationM: progress?.offRouteM, snapped: confidentlyOnRoute, routeFetching: route.isFetching, rerouteConfirmations: offRoute.current.count }, null, 2)}</pre></details>}
      {latest.isError && !denied && (
        <Failure error={latest.error} retry={latest.refetch} />
      )}
      </div>; return typeof journeyPanel === 'function' ? journeyPanel(diagnostics, trackingLive) : <>{journeyPanel}{diagnostics}</>; })()}
    </section>
  );
}
