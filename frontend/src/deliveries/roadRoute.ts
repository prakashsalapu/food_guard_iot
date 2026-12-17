import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { accountClient } from '../auth/api';
import { pointSchema } from '../auth/contracts';

export function useRoadRoute(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['private', 'delivery-road-route', id],
    queryFn: async () => z.object({ distanceM: z.number().nonnegative(), durationSeconds: z.number().nonnegative(), lines: z.array(z.array(pointSchema)), source: z.enum(['pickup', 'volunteer']).default('pickup') }).parse((await accountClient.get(`/deliveries/${id}/route`)).data.data),
    enabled,
    staleTime: 300000,
    refetchInterval: enabled ? 60000 : false,
    retry: false,
  });
}
