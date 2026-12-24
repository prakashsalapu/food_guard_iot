import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { LocateFixed, MapPinned } from 'lucide-react';
import { Button, Skeleton } from '../components/ui/foundation';
import { localTime, type Point } from '../food/api';
import type { MapProps } from '../food/MapCanvas';
import { Failure } from '../food/shared';
import { useAuth } from '../auth/store';
import { deliveryApi, keys, refreshDeliveries } from './api';
import { advanceOffRoute, routeProgress } from './navigation';
import { RouteEstimate, useRoadRoute, useTrackingClock, isFreshLocation } from '../deliveries/roadRoute';

const MapCanvas = lazy(() => import('../food/MapCanvas'));
type TrackingState = { message: string; point?: Point; sent?: string; accuracyM?: number; capturedAt?: string; heading?: number; sharing?: boolean; uploadFailed?: boolean };
export function Tracking({
  id,
  pickup,
  destination,
  allowed,
  pickupAt,
  routePhase,
  journeyPanel,
  navigationNotice,
}: {
  id: string;
  pickup?: Point;
  destination?: Point;
  allowed: boolean;
  pickupAt?: string | null;
  routePhase: 'pickup' | 'dropoff';
  journeyPanel?: ReactNode | ((diagnostics: ReactNode, trackingLive: boolean) => ReactNode);
  navigationNotice?: ReactNode;
}) {
  const [consent, setConsent] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const [muted, setMuted] = useState(true);
  const offRoute = useRef({ count: 0, lastFix: '', lastRequest: 0 });
  const lastSpoken = useRef('');
  const now = useTrackingClock();
  const [refreshKey, setRefreshKey] = useState(0);
  const [recenterRequest, setRecenterRequest] = useState(0);
  const route = useRoadRoute(id, !!pickup && !!destination);
  const [visible, setVisible] = useState(!document.hidden);
  const [online, setOnline] = useState(navigator.onLine);
  const [state, setState] = useState<TrackingState>();
  const latest = useQuery({
    queryKey: keys.location(id),
    queryFn: () => deliveryApi.latest(id),
    enabled: allowed,
    refetchInterval: 15000,
  });
  const error = latest.error;
  const denied =
    axios.isAxiosError(error) &&
    [401, 403, 404, 409].includes(error.response?.status ?? 0);
  useEffect(() => {
    if (!allowed || sessionStorage.getItem(`foodguard-location-consent:${id}`) !== 'yes' || !navigator.permissions?.query) return;
    let active = true;
    void navigator.permissions.query({ name: 'geolocation' }).then(permission => {
      if (active && permission.state === 'granted') setConsent(true);
    }).catch(() => {});
    return () => { active = false; };
  }, [allowed, id]);
  useEffect(() => {
    if (!navigation || !consent || !allowed || !visible || !('wakeLock' in navigator)) return;
    let active = true;
    let lock: WakeLockSentinel | undefined;
    void navigator.wakeLock.request('screen').then(value => {
      if (!active) void value.release();
      else lock = value;
    }).catch(() => {});
    return () => { active = false; if (lock) void lock.release(); };
  }, [navigation, consent, allowed, visible]);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
      if (!navigator.onLine) setState(old => old?.sharing ? { ...old, sharing: false } : old);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    if (!consent || !allowed || !visible || denied || !navigator.geolocation)
      return;
    setState(old => old?.sharing ? { ...old, sharing: false } : old);
    let subscribed = true;
    let pending = false;
    let lastAttempt = 0;
    let lastSentTimestamp = 0;
    let lastFixTimestamp = 0;
    const controller = new AbortController();
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        if (!subscribed || document.hidden || !useAuth.getState().user) return;
        const age = Date.now() - position.timestamp;
        if (!Number.isFinite(position.timestamp) || age > 15000 || age < -5000 ||
            !Number.isFinite(position.coords.latitude) || !Number.isFinite(position.coords.longitude) ||
            Math.abs(position.coords.latitude) > 90 || Math.abs(position.coords.longitude) > 180 ||
            !Number.isFinite(position.coords.accuracy) || position.coords.accuracy < 0) return;
        if (position.timestamp < lastFixTimestamp) return;
        lastFixTimestamp = position.timestamp;
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        const beforePickup =
          pickupAt && position.timestamp < Date.parse(pickupAt);
        setState((old) => ({
          ...old,
          point,
          accuracyM: position.coords.accuracy,
          capturedAt: new Date(position.timestamp).toISOString(),
          sharing: beforePickup ? false : old?.sharing,
          heading: position.coords.speed != null && position.coords.speed >= 1 && position.coords.heading != null && Number.isFinite(position.coords.heading) && position.coords.accuracy <= 50 ? position.coords.heading : undefined,
          message: beforePickup
            ? 'Waiting for a GPS fix captured after pickup.'
            : !navigator.onLine
              ? 'GPS acquired. Sharing will resume when connected.'
              : old?.sharing
                ? 'Sharing location'
                : 'GPS acquired. Sending location…',
        }));
        if (
          beforePickup ||
          !navigator.onLine ||
          pending ||
          position.timestamp <= lastSentTimestamp ||
          Date.now() - lastAttempt < (position.coords.speed != null && position.coords.speed >= 3 ? 2000 : position.coords.speed != null && position.coords.speed < 0.5 ? 5000 : 4000) ||
          Date.now() - position.timestamp > 15000
        )
          return;
        pending = true;
        lastSentTimestamp = position.timestamp;
        lastAttempt = Date.now();
        void deliveryApi
          .location(id, position, controller.signal)
          .then((saved) => {
            if (subscribed)
              setState((old) => ({
                ...old,
                sent: saved.capturedAt,
                sharing: true,
                uploadFailed: false,
                message: 'Sharing location',
              }));
          })
          .catch((err: unknown) => {
            if (!subscribed) return;
            if (
              axios.isAxiosError(err) &&
              [401, 403, 404, 409].includes(err.response?.status ?? 0)
            ) {
              setConsent(false);
              setState({
                message:
                  'Tracking stopped. Check your current delivery and location permissions before starting again.',
              });
              void refreshDeliveries();
            } else {
              lastSentTimestamp = 0;
              setState((old) => ({
                ...old,
                sharing: false,
                uploadFailed: true,
                message: 'GPS available. Location upload failed.',
              }));
            }
          })
          .finally(() => {
            pending = false;
          });
      },
      (err) => {
        if (!subscribed) return;
        setState({
          message:
            err.code === 1
              ? 'Location permission denied. You can still coordinate using the addresses.'
              : 'GPS unavailable. Check your device signal and try again.',
        });
        if (err.code === 1) setConsent(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 },
    );
    return () => {
      subscribed = false;
      controller.abort();
      navigator.geolocation.clearWatch(watch);
    };
  }, [id, consent, allowed, visible, online, denied, pickupAt, refreshKey]);
  const current = allowed && !denied ? (consent ? (state?.point ?? latest.data ?? undefined) : (latest.data ?? undefined)) : undefined;
  const localFix = !!(consent && state?.point);
  const trackingLive = !!(consent && allowed && !denied && visible && online && state?.sharing && state.sent && now - Date.parse(state.sent) <= 15000 && isFreshLocation(state.sent, now) && state.capturedAt && now - Date.parse(state.capturedAt) <= 15000 && isFreshLocation(state.capturedAt, now));
  const currentFresh = localFix && trackingLive;
  const progress = useMemo(() => currentFresh && state?.point && state.accuracyM !== undefined && state.accuracyM <= 50 && route.data
    ? routeProgress(state.point, route.data.lines[0] ?? [], route.data.steps ?? [], route.data.durationSeconds) : undefined,
  [currentFresh, state?.point, state?.accuracyM, route.data]);
  useEffect(() => {
    if (!navigation || !progress || !state?.capturedAt || offRoute.current.lastFix === state.capturedAt) return;
    offRoute.current.lastFix = state.capturedAt;
    const decision = advanceOffRoute(offRoute.current.count, progress.offRouteM, state.accuracyM ?? 50, offRoute.current.lastRequest, route.dataUpdatedAt ?? 0, Date.now());
    offRoute.current.count = decision.count;
    if (decision.reroute && !route.isFetching) {
      offRoute.current.lastRequest = Date.now();
      void route.refetch();
    }
  }, [navigation, progress, state?.capturedAt, state?.accuracyM, route.isFetching, route.refetch, route.dataUpdatedAt]);
  useEffect(() => {
    if (!navigation || muted || !progress?.step?.instruction || !('speechSynthesis' in window)) return;
    const key = `${routePhase}:${progress.stepIndex}:${progress.step.instruction}`;
    if (lastSpoken.current === key) return;
    lastSpoken.current = key;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(progress.step.instruction));
  }, [navigation, muted, progress?.step?.instruction, progress?.stepIndex, routePhase]);
  useEffect(() => { if (!allowed) setNavigation(false); }, [allowed]);
  useEffect(() => { if (!navigation && 'speechSynthesis' in window) window.speechSynthesis.cancel(); }, [navigation]);
  const pickupLat = pickup?.lat, pickupLng = pickup?.lng;
  const destinationLat = destination?.lat, destinationLng = destination?.lng;
  const currentLat = current?.lat, currentLng = current?.lng;
  const markerHeading = localFix && currentFresh ? state?.heading : undefined;
  const markers = useMemo<NonNullable<MapProps['markers']>>(() => [
    ...(pickupLat !== undefined && pickupLng !== undefined ? [{ point: { lat: pickupLat, lng: pickupLng }, kind: 'pickup' as const, label: 'Pickup', color: '#047857' }] : []),
    ...(destinationLat !== undefined && destinationLng !== undefined ? [{ point: { lat: destinationLat, lng: destinationLng }, kind: 'dropoff' as const, label: 'Destination', color: '#2563a1' }] : []),
    ...(currentLat !== undefined && currentLng !== undefined ? [{ point: { lat: currentLat, lng: currentLng }, kind: 'volunteer' as const, stale: !currentFresh, heading: markerHeading, label: `${localFix ? 'Your location' : 'Volunteer location'} - ${currentFresh ? 'Live GPS' : 'Stale GPS'}`, color: '#a9431f' }] : []),
  ], [pickupLat, pickupLng, destinationLat, destinationLng, currentLat, currentLng, currentFresh, localFix, markerHeading]);
  const toggleSharing = () => { if (consent) sessionStorage.removeItem(`foodguard-location-consent:${id}`); else sessionStorage.setItem(`foodguard-location-consent:${id}`, 'yes'); setState(consent ? { message: 'Location sharing stopped.', sent: state?.sent } : undefined); setConsent(!consent); };
  const sent =
    allowed && !denied ? (state?.sent ?? latest.data?.capturedAt) : undefined;
  const stale =
    sent &&
    ((sent === latest.data?.capturedAt && latest.data.stale) ||
      !isFreshLocation(sent, now));
  return (
    <section className={`rider-map${navigation ? ' rider-map--navigation' : ''}`} id="rider-map" aria-label="Delivery map and location sharing">
      <div className="rider-map-canvas">
      {!!markers.length && (
        <Suspense fallback={<Skeleton label="Loading delivery map" />}>
          <MapCanvas markers={markers} routeLines={route.data?.lines} viewportKey={[id, routePhase, pickup?.lat, pickup?.lng, destination?.lat, destination?.lng].join(':')} recenterRequest={recenterRequest} follow={navigation} />
        </Suspense>
      )}
      {navigation && <div className="rider-navigation-banner" role="status"><strong>{progress?.stepDistance !== undefined ? `${Math.round(progress.stepDistance)} m` : 'Waiting for route'}</strong><span>{progress?.step?.instruction || 'Turn guidance unavailable'}</span></div>}
      {navigation && <div className="rider-navigation-info">{navigationNotice}{progress ? <><strong>{Math.ceil(progress.seconds / 60)} min</strong><span>{progress.remainingM < 1000 ? `${Math.round(progress.remainingM)} m` : `${(progress.remainingM / 1000).toFixed(1)} km`} remaining</span><span>Estimated arrival {new Date(now + progress.seconds * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span></> : 'Waiting for a fresh location and route'}</div>}
      <div className="rider-sharing-indicator" role="status">{!consent || !allowed || denied ? 'Location sharing off' : !visible || !online ? 'Location sharing paused' : trackingLive ? 'Location sharing on' : state?.uploadFailed ? 'Location sharing unavailable' : 'Location sharing waiting for GPS'}</div>

      {!markers.length && <p role="status">Delivery locations are unavailable.</p>}
      <div className="rider-map-controls">{allowed && <Button variant="secondary" aria-label={navigation ? 'Exit navigation' : 'Start navigation'} onClick={() => setNavigation(value => !value)}>{navigation ? 'Exit' : 'Navigate'}</Button>}{navigation && 'speechSynthesis' in window && <Button variant="secondary" aria-label={muted ? 'Enable voice guidance' : 'Mute voice guidance'} onClick={() => { setMuted(value => !value); lastSpoken.current = ''; if (!muted) window.speechSynthesis.cancel(); }}>{muted ? 'Voice off' : 'Voice on'}</Button>}{!!markers.length && <Button variant="secondary" className="rider-recenter" aria-label="Recenter map" title="Recenter map" onClick={() => setRecenterRequest(value => value + 1)}><LocateFixed size={20} /></Button>}{allowed && !denied && navigator.geolocation && <Button variant="secondary" aria-label={consent ? 'Stop sharing location' : 'Start sharing location'} title={consent ? 'Stop sharing location' : 'Start sharing location'} onClick={toggleSharing}><MapPinned size={19} /></Button>}</div>
      </div>
      {(() => { const diagnostics = <div className="rider-tracking-details">
      {route.data && <RouteEstimate route={route.data} liveAllowed={trackingLive} />}
      {route.isError && <p role="status">Road route unavailable. Pickup and destination markers remain available.</p>}
      {!route.data && !route.isError && <p role="status">{route.isFetching ? 'Loading road route...' : 'Road route unavailable or waiting for a fresh shared location.'}</p>}
      {!route.data?.steps?.length && <p>Turn guidance is unavailable for this route.</p>}
      <p role="status">
        {!navigator.geolocation
          ? 'GPS unavailable in this browser.'
          : denied
            ? 'Location access is unavailable for this delivery.'
            : !allowed
              ? 'Location sharing becomes available when heading to pickup.'
              : consent && !visible
                ? 'Sharing is paused while this page is hidden.'
                : consent && !online
                  ? 'Sharing is paused while offline.'
                  : consent && state?.sharing && !trackingLive
                    ? 'Waiting for a fresh shared GPS location.'
                    : (state?.message ??
                  (consent ? 'Waiting for GPS…' : 'Location sharing is off.'))}
      </p>
      {consent && state?.accuracyM !== undefined && Number.isFinite(state.accuracyM) && <p>Current GPS accuracy approximately {Math.round(state.accuracyM)} metres.</p>}
      {!consent && latest.data && <p>Last shared GPS accuracy approximately {Math.round(latest.data.accuracyM)} metres.</p>}
      {((consent && state?.accuracyM !== undefined && state.accuracyM > 100) || (!consent && latest.data && latest.data.accuracyM > 100)) && <p role="status">GPS accuracy is low; the location may be imprecise.</p>}
      {consent && allowed && !denied && <Button variant="secondary" onClick={() => setRefreshKey(value => value + 1)}>Refresh GPS location</Button>}
      {sent && (
        <p>
          Last location update <time dateTime={sent}>{localTime(sent)}</time>
          {stale ? ' · Stale' : ''}
        </p>
      )}
      {latest.isError && !denied && (
        <Failure error={latest.error} retry={latest.refetch} />
      )}
      {allowed && !denied && navigator.geolocation && (
        <Button
          variant="secondary"
          onClick={toggleSharing}
        >
          {consent ? 'Stop sharing location' : 'Start sharing location'}
        </Button>
      )}
      </div>; return typeof journeyPanel === 'function' ? journeyPanel(diagnostics, trackingLive) : <>{journeyPanel}{diagnostics}</>; })()}
    </section>
  );
}
