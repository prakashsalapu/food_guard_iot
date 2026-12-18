import { queryClient } from '../lib/query-client';
import { foodKeys, foodApi, type Food, type Page } from '../food/api';
import { deliveryApi, type Job } from '../volunteer/api';

// Dashboard aggregates must read every page. A failed page fails the query rather
// than displaying a partial count as a platform total.
async function collect<T>(read: (cursor?: string) => Promise<Page<T>>) {
  const rows: T[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await read(cursor);
    rows.push(...page.data);
    cursor = page.nextCursor ?? undefined;
    if (cursor) {
      if (seen.has(cursor)) throw new Error('Repeated page cursor');
      seen.add(cursor);
    }
  } while (cursor);
  return rows;
}

export const allDonations = (): Promise<Food[]> => collect((cursor) => cursor ? foodApi.list({}, cursor) : queryClient.fetchQuery({
  queryKey: [...foodKeys.list('donor', {}), 'preview'], queryFn: () => foodApi.list({}), staleTime: 15000,
}));
export const allRequests = () => collect((cursor) => cursor ? foodApi.requests({}, cursor) : queryClient.fetchQuery({
  queryKey: [...foodKeys.requests('orphanage', {}), 'preview'], queryFn: () => foodApi.requests({}), staleTime: 15000,
}));
export const allDeliveries = (view: 'active' | 'history') =>
  collect<Job>((cursor) => deliveryApi.list({ view }, cursor, 100));
