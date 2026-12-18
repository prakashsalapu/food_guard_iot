import { queryClient } from '../lib/query-client';
import { foodKeys, foodApi } from '../food/api';
import { deliveryApi } from '../volunteer/api';

// Charts use database aggregates. Record previews remain a single bounded page.
export const allDonations = () => queryClient.fetchQuery({
  queryKey: [...foodKeys.root, 'category-summary'], queryFn: foodApi.categorySummary, staleTime: 15000,
});
export const allDeliveries = async (view: 'active' | 'history') =>
  (await deliveryApi.list({ view }, undefined, 12)).data;
export const dashboardSummaryKey = ['private', 'volunteer', 'summary'] as const;
