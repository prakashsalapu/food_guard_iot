import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Button, Card, Skeleton } from '../components/ui/foundation';
import { localTime, type Point } from '../food/api';
import { Failure } from '../food/shared';
import { useAuth } from '../auth/store';
import { deliveryApi, keys, refreshDeliveries } from './api';
import { RouteEstimate, useRoadRoute, useTrackingClock, isFreshLocation } from '../deliveries/roadRoute';

const MapCanvas = lazy(() => import('../food/MapCanvas'));
const uploadInterval = 10000;
type TrackingState = { message: string; point?: Point; sent?: string; accuracyM?: number };
export function Tracking({
  id,
  pickup,
  destination,
  allowed,
  pickupAt,
}: {
  id: string;
  pickup?: Point;
  destination?: Point;
  allowed: boolean;
  pickupAt?: string | null;
}) {
  const [consent, setConsent] = useState(false);
  const now = useTrackingClock();
  const [refreshKey, setRefreshKey] = useState(0);
  const route = useRoadRoute(id, !!pickup && !!destination);
  const [visible, setVisible] = useState(!document.hidden);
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
    if (!consent || !allowed || !visible || denied || !navigator.geolocation)
      return;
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
          message: beforePickup
            ? 'Waiting for a GPS fix captured after pickup.'
            : !navigator.onLine
              ? 'GPS acquired. Sharing will resume when connected.'
              : old?.sent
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
              setState({
                point,
                accuracyM: position.coords.accuracy,
                sent: saved.capturedAt,
                message: 'Sharing location',
              });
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
                point,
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
  const markers = [
    ...(pickup ? [{ point: pickup, label: 'Pickup', color: '#047857' }] : []),
    ...(destination
      ? [{ point: destination, label: 'Destination', color: '#2563a1' }]
      : []),
    ...(current
      ? [{ point: current, label: consent && state?.point ? 'Your current location' : 'Last shared volunteer location', color: '#a9431f' }]
      : []),
  ];
  const sent =
    allowed && !denied ? (state?.sent ?? latest.data?.capturedAt) : undefined;
  const stale =
    sent &&
    ((sent === latest.data?.capturedAt && latest.data.stale) ||
      !isFreshLocation(sent, now));
  return (
    <Card className="volunteer-panel rider-map">
      <h2>Delivery map and location sharing</h2>
      {!!markers.length && (
        <Suspense fallback={<Skeleton label="Loading delivery map" />}>
          <MapCanvas markers={markers} routeLines={route.data?.lines} />
        </Suspense>
      )}
      {route.data && <RouteEstimate route={route.data} />}
      {route.isError && <p role="status">Road route unavailable. Pickup and destination markers remain available.</p>}
      <p role="status">
        {!navigator.geolocation
          ? 'GPS unavailable in this browser.'
          : denied
            ? 'Location access is unavailable for this delivery.'
            : !allowed
              ? 'Location sharing becomes available when heading to pickup.'
              : consent && !visible
                ? 'Sharing is paused while this page is hidden.'
                : (state?.message ??
                  (consent ? 'Waiting for GPS…' : 'Location sharing is off.'))}
      </p>
      {consent && state?.accuracyM !== undefined && Number.isFinite(state.accuracyM) && <p>Current GPS accuracy approximately {Math.round(state.accuracyM)} metres.</p>}
      {!consent && latest.data && <p>Last shared GPS accuracy approximately {Math.round(latest.data.accuracyM)} metres.</p>}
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
          onClick={() => {
            setState(
              consent
                ? { message: 'Location sharing stopped.', sent: state?.sent }
                : undefined,
            );
            setConsent(!consent);
          }}
        >
          {consent ? 'Stop sharing location' : 'Start sharing location'}
        </Button>
      )}
    </Card>
  );
}
