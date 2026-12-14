import { foodApi, type Food, type Page } from '../food/api';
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

export const allDonations = (): Promise<Food[]> => collect((cursor) => foodApi.list({}, cursor));
export const allRequests = () => collect((cursor) => foodApi.requests({}, cursor));
export const allDeliveries = (view: 'active' | 'history') =>
  collect<Job>((cursor) => deliveryApi.list({ view }, cursor, 100));
