import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';

export function useRoadRoute(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['private', 'delivery-road-route', id],
    queryFn: async () => z.object({ distanceM: z.number().nonnegative(), durationSeconds: z.number().nonnegative(), lines: z.array(z.array(pointSchema)), source: z.enum(['pickup', 'volunteer']).default('pickup'), destination: z.enum(['pickup', 'dropoff']).default('dropoff'), calculatedAt: z.string().optional(), locationCapturedAt: z.string().optional() }).parse((await accountClient.get(`/deliveries/${id}/route`)).data.data),
    enabled,
    staleTime: 300000,
    refetchInterval: enabled ? 60000 : false,
    retry: false,
  });
}

export function arrivalEstimate(route: { source: string; calculatedAt?: string; locationCapturedAt?: string; durationSeconds: number } | undefined, now: number) {
  if (route?.source !== 'volunteer' || !route.calculatedAt) return null;
  const calculated = Date.parse(route.calculatedAt);
  if (route.locationCapturedAt && !isFreshLocation(route.locationCapturedAt, now)) return null;
  const arrival = calculated + route.durationSeconds * 1000;
  return Number.isFinite(calculated) && now - calculated >= -5000 && now - calculated < 60000 && arrival > now ? new Date(arrival) : null;
}
export function isFreshLocation(capturedAt: string, now = Date.now()) {
  const age = now - Date.parse(capturedAt);
  return Number.isFinite(age) && age >= -5000 && age < 60000;
}
export function useTrackingClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  return now;
}
export function RouteEstimate({ route }: { route: NonNullable<ReturnType<typeof useRoadRoute>['data']> }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const arrival = arrivalEstimate(route, now);
  return <p>{route.source === 'pickup' ? 'Static pickup-to-destination route · ' : arrival ? 'Live GPS route · ' : 'Last calculated GPS route · '}{(route.distanceM / 1000).toFixed(1)} km to {route.destination === 'pickup' ? 'pickup' : 'recipient'} · Estimated driving time {Math.ceil(route.durationSeconds / 60)} min.
    {arrival && <> Estimated arrival <time dateTime={arrival.toISOString()}>{arrival.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>.</>}
    {' '}<a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Routing by Geoapify</a>. Traffic and stops may change arrival time.</p>;
}
