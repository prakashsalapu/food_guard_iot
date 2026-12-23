import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { LocateFixed, MapPinned } from 'lucide-react';
import { Button, Skeleton } from '../components/ui/foundation';
import { localTime, type Point } from '../food/api';
import type { MapProps } from '../food/MapCanvas';
import { Failure } from '../food/shared';
import { useAuth } from '../auth/store';
import { deliveryApi, keys, refreshDeliveries } from './api';
import { RouteEstimate, useRoadRoute, useTrackingClock, isFreshLocation } from '../deliveries/roadRoute';

const MapCanvas = lazy(() => import('../food/MapCanvas'));
const uploadInterval = 10000;
type TrackingState = { message: string; point?: Point; sent?: string; accuracyM?: number; capturedAt?: string; heading?: number; sharing?: boolean; uploadFailed?: boolean };
export function Tracking({
  id,
  pickup,
  destination,
  allowed,
  pickupAt,
  routePhase,
  journeyPanel,
}: {
  id: string;
  pickup?: Point;
  destination?: Point;
  allowed: boolean;
  pickupAt?: string | null;
  routePhase: 'pickup' | 'dropoff';
  journeyPanel?: ReactNode | ((diagnostics: ReactNode, trackingLive: boolean) => ReactNode);
}) {
  const [consent, setConsent] = useState(false);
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
    const controller = new AbortController();
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        if (!subscribed || document.hidden || !useAuth.getState().user) return;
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
          Date.now() - lastAttempt < uploadInterval ||
          Date.now() - position.timestamp > 15000
        )
          return;
        pending = true;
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
            } else
              setState((old) => ({
                ...old,
                sharing: false,
                uploadFailed: true,
                message: 'GPS available. Location upload failed.',
              }));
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
  }, [id, consent, allowed, visible, denied, pickupAt, refreshKey]);
  const current = allowed && !denied ? (consent ? (state?.point ?? latest.data ?? undefined) : (latest.data ?? undefined)) : undefined;
  const localFix = !!(consent && state?.point);
  const trackingLive = !!(consent && allowed && !denied && visible && online && state?.sharing && state.sent && isFreshLocation(state.sent, now) && state.capturedAt && isFreshLocation(state.capturedAt, now));
  const currentFresh = localFix && trackingLive;
  const pickupLat = pickup?.lat, pickupLng = pickup?.lng;
  const destinationLat = destination?.lat, destinationLng = destination?.lng;
  const currentLat = current?.lat, currentLng = current?.lng;
  const markerHeading = localFix && currentFresh ? state?.heading : undefined;
  const markers = useMemo<NonNullable<MapProps['markers']>>(() => [
    ...(pickupLat !== undefined && pickupLng !== undefined ? [{ point: { lat: pickupLat, lng: pickupLng }, kind: 'pickup' as const, label: 'Pickup', color: '#047857' }] : []),
    ...(destinationLat !== undefined && destinationLng !== undefined ? [{ point: { lat: destinationLat, lng: destinationLng }, kind: 'dropoff' as const, label: 'Destination', color: '#2563a1' }] : []),
    ...(currentLat !== undefined && currentLng !== undefined ? [{ point: { lat: currentLat, lng: currentLng }, kind: 'volunteer' as const, stale: !currentFresh, heading: markerHeading, label: `${localFix ? 'Your location' : 'Volunteer location'} - ${currentFresh ? 'Live GPS' : 'Stale GPS'}`, color: '#a9431f' }] : []),
  ], [pickupLat, pickupLng, destinationLat, destinationLng, currentLat, currentLng, currentFresh, localFix, markerHeading]);
  const toggleSharing = () => { setState(consent ? { message: 'Location sharing stopped.', sent: state?.sent } : undefined); setConsent(!consent); };
  const sent =
    allowed && !denied ? (state?.sent ?? latest.data?.capturedAt) : undefined;
  const stale =
    sent &&
    ((sent === latest.data?.capturedAt && latest.data.stale) ||
      !isFreshLocation(sent, now));
  return (
    <section className="rider-map" id="rider-map" aria-label="Delivery map and location sharing">
      <div className="rider-map-canvas">
      {!!markers.length && (
        <Suspense fallback={<Skeleton label="Loading delivery map" />}>
          <MapCanvas markers={markers} routeLines={route.data?.lines} viewportKey={[id, routePhase, pickup?.lat, pickup?.lng, destination?.lat, destination?.lng].join(':')} recenterRequest={recenterRequest} />
        </Suspense>
      )}
      <div className="rider-sharing-indicator" role="status">{!consent || !allowed || denied ? 'Location sharing off' : !visible || !online ? 'Location sharing paused' : trackingLive ? 'Location sharing on' : state?.uploadFailed ? 'Location sharing unavailable' : 'Location sharing waiting for GPS'}</div>

      {!markers.length && <p role="status">Delivery locations are unavailable.</p>}
      <div className="rider-map-controls">{!!markers.length && <Button variant="secondary" className="rider-recenter" aria-label="Recenter map" title="Recenter map" onClick={() => setRecenterRequest(value => value + 1)}><LocateFixed size={20} /></Button>}{allowed && !denied && navigator.geolocation && <Button variant="secondary" aria-label={consent ? 'Stop sharing location' : 'Start sharing location'} title={consent ? 'Stop sharing location' : 'Start sharing location'} onClick={toggleSharing}><MapPinned size={19} /></Button>}</div>
      </div>
      {(() => { const diagnostics = <div className="rider-tracking-details">
      {route.data && <RouteEstimate route={route.data} liveAllowed={trackingLive} />}
      {route.isError && <p role="status">Road route unavailable. Pickup and destination markers remain available.</p>}
      {!route.data && !route.isError && <p role="status">{route.isFetching ? 'Loading road route...' : 'Road route unavailable or waiting for a fresh shared location.'}</p>}
      <p>Turn-by-turn instructions are not available in FoodGuard.</p>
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
