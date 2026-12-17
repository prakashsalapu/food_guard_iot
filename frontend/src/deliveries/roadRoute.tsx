import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';

export function useRoadRoute(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['private', 'delivery-road-route', id],
    queryFn: async () => z.object({ distanceM: z.number().nonnegative(), durationSeconds: z.number().nonnegative(), lines: z.array(z.array(pointSchema)), source: z.enum(['pickup', 'volunteer']).default('pickup'), destination: z.enum(['pickup', 'dropoff']).default('dropoff'), calculatedAt: z.string().optional() }).parse((await accountClient.get(`/deliveries/${id}/route`)).data.data),
    enabled,
    staleTime: 300000,
    refetchInterval: enabled ? 60000 : false,
    retry: false,
  });
}

export function RouteEstimate({ route }: { route: NonNullable<ReturnType<typeof useRoadRoute>['data']> }) {
  const arrival = route.source === 'volunteer' && route.calculatedAt
    ? new Date(Date.parse(route.calculatedAt) + route.durationSeconds * 1000) : null;
  return <p>{(route.distanceM / 1000).toFixed(1)} km to {route.destination === 'pickup' ? 'pickup' : 'recipient'} · Estimated driving time {Math.ceil(route.durationSeconds / 60)} min.
    {arrival && <> Estimated arrival <time dateTime={arrival.toISOString()}>{arrival.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>.</>}
    {' '}<a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Routing by Geoapify</a>. Traffic and stops may change arrival time.</p>;
}
