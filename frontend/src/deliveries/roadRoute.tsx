import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import axios from 'axios';
import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';
import { deliveryApi, keys } from '../volunteer/api';

export function useRoadRoute(id: string, enabled: boolean, language: 'en-IN' | 'te-IN' = 'en-IN', navigation = false) {
  const client = useQueryClient();
  const delivery = useQuery({ queryKey: keys.detail(id), queryFn: () => deliveryApi.detail(id), enabled, staleTime: 10000, refetchInterval: enabled ? 15000 : false });
  const heading = delivery.data?.progressStatus === 'HEADING_TO_PICKUP';
  const pickup = pointSchema.safeParse({ lat: delivery.data?.pickupLat, lng: delivery.data?.pickupLng });
  const dropoff = pointSchema.safeParse({ lat: delivery.data?.dropoffLat, lng: delivery.data?.dropoffLng });
  const custody = !!delivery.data && ((delivery.data.status === 'ASSIGNED' && heading) || ['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(delivery.data.status));
  const needLocation = enabled && custody && pickup.success && dropoff.success && !delivery.isError;
  const location = useQuery({ queryKey: keys.location(id), queryFn: () => deliveryApi.latest(id), enabled: needLocation, refetchInterval: needLocation ? 15000 : false });
  // The server requires a fresh, shared GPS fix for the journey to pickup.
  const fresh = !location.isError && !!location.data && !location.data.stale && isFreshLocation(location.data.capturedAt, Date.now() + 5000);
  const blockedKey = ['private', 'delivery-route-unavailable-location', id];
  const blocked = useQuery<string | null>({ queryKey: blockedKey, queryFn: async () => null, enabled: false });
  const ready = enabled && custody && !delivery.isError && pickup.success && dropoff.success && (fresh && location.data?.capturedAt !== blocked.data);
  const destination = heading ? pickup : dropoff;
  const destinationKey = destination.success ? `${destination.data.lat}:${destination.data.lng}` : '';
  const route = useQuery({
    queryKey: ['private', 'delivery-road-route', id, heading ? 'pickup' : 'dropoff', language, destinationKey],
    queryFn: async ({ signal }) => {
      const attemptedLocation = location.data?.capturedAt;
      try {
        const result = z.object({ distanceM: z.number().nonnegative(), durationSeconds: z.number().nonnegative(), lines: z.array(z.array(pointSchema)), steps: z.array(z.object({ instruction: z.string(), maneuver: z.string(), distanceM: z.number(), end: pointSchema.optional() })).optional(), source: z.enum(['pickup', 'volunteer']).default('pickup'), destination: z.enum(['pickup', 'dropoff']).default('dropoff'), calculatedAt: z.string().optional(), locationCapturedAt: z.string().optional() }).parse((await accountClient.get(`/deliveries/${id}/route`, { params: { language }, signal })).data.data);
        if (result.destination !== (heading ? 'pickup' : 'dropoff') || (result.locationCapturedAt && attemptedLocation && Date.parse(result.locationCapturedAt) < Date.parse(attemptedLocation) - 60000)) throw new Error('Route response no longer matches the current delivery or location.');
        return result;
      } catch (error) {
        if (import.meta.env.DEV) console.debug('[GPS] route request failed', { status: axios.isAxiosError(error) ? error.response?.status : undefined, code: axios.isAxiosError(error) ? error.response?.data?.code : undefined });
        if (attemptedLocation && locationUnavailable(error)) client.setQueryData(blockedKey, attemptedLocation);
        throw error;
      }
    },
    enabled: ready,
    staleTime: 60000,
    refetchInterval: query => ready && !locationUnavailable(query.state.error) && (!navigation || !!query.state.error) ? 60000 : false,
    refetchOnWindowFocus: query => Date.now() - Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt) >= 60000,
    refetchOnReconnect: query => Date.now() - Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt) >= 60000,
    retry: false,
  });
  const unavailable = locationUnavailable(route.error);
  useEffect(() => {
    if (ready && unavailable && location.data?.capturedAt && location.data.capturedAt !== blocked.data) void route.refetch();
  }, [ready, unavailable, location.data?.capturedAt, blocked.data, route.refetch]);
  const denied = [delivery.error, location.error, route.error].some(error => axios.isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0));
  return { ...route, data: enabled && custody && !denied && pickup.success && dropoff.success ? route.data : undefined,
    isError: delivery.isError || (needLocation && location.isError) || (route.isError && !unavailable),
    error: delivery.error || (needLocation && location.error) || (unavailable ? null : route.error) };
}

function locationUnavailable(error: unknown) {
  return axios.isAxiosError(error) && error.response?.status === 409 && error.response.data?.code === 'LOCATION_UNAVAILABLE';
}

export function arrivalEstimate(route: { source: string; calculatedAt?: string; locationCapturedAt?: string; durationSeconds: number } | undefined, now: number) {
  if (route?.source !== 'volunteer' || !route.calculatedAt || !route.locationCapturedAt) return null;
  const calculated = Date.parse(route.calculatedAt);
  if (!isFreshLocation(route.locationCapturedAt, now)) return null;
  const arrival = calculated + route.durationSeconds * 1000;
  return Number.isFinite(calculated) && now - calculated >= -5000 && now - calculated < 60000 && arrival > now ? new Date(arrival) : null;
}
export function isFreshLocation(capturedAt: string, now = Date.now()) {
  const age = now - Date.parse(capturedAt);
  return Number.isFinite(age) && age >= -5000 && age < 60000;
}
export function useTrackingClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    window.addEventListener('focus', update); window.addEventListener('pageshow', update); document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('pageshow', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  return now;
}
export function GoogleMapsAttribution() {
  return <span translate="no" style={{ fontFamily: 'Roboto, sans-serif', fontStyle: 'normal', fontWeight: 400, fontSize: '12px', color: '#1f1f1f', whiteSpace: 'nowrap', letterSpacing: 'normal' }}>Google Maps</span>;
}

export function RouteEstimate({ route, liveAllowed = true }: { route: NonNullable<ReturnType<typeof useRoadRoute>['data']>; liveAllowed?: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const arrival = liveAllowed ? arrivalEstimate(route, now) : null;
  return <section aria-label="Route estimate"><dl className="food-display-facts"><dt>Route</dt><dd>{route.source === 'pickup' ? 'Pickup to destination' : arrival ? 'Live GPS route' : 'Last calculated GPS route'}</dd><dt>Distance to {route.destination === 'pickup' ? 'pickup' : 'recipient'}</dt><dd>{(route.distanceM / 1000).toFixed(1)} km</dd><dt>Estimated driving time</dt><dd>{Math.ceil(route.durationSeconds / 60)} min</dd>{arrival && <><dt>Estimated arrival</dt><dd><time dateTime={arrival.toISOString()}>{arrival.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time></dd></>}</dl><p><GoogleMapsAttribution />. Traffic and stops may change arrival time.</p></section>;
}
