import { QueryClient } from '@tanstack/react-query';
import axios from 'axios';

export function transientReadFailure(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  if (error.code === 'ERR_CANCELED') return false;
  return !error.response || [408, 429, 500, 502, 503, 504].includes(error.response.status);
}

export function usableData<T>(query: { data: T | undefined; error: unknown }): T | undefined {
  return query.error && !transientReadFailure(query.error) ? undefined : query.data;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});
// Dashboard reads remain fresh for short navigation and share in-flight work.
// Mutations keep retry disabled and explicit invalidations remain immediate.
for (const area of ['admin-overview', 'food', 'volunteer', 'orphanage', 'donor', 'profile', 'notifications']) {
  queryClient.setQueryDefaults(['private', area], {
    staleTime: 15000,
    retry: (count, error) => count < 1 && transientReadFailure(error) && !(axios.isAxiosError(error) && error.response?.status === 429),
    retryDelay: 1000,
  });
}
