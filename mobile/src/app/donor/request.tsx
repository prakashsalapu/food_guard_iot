import { foodAmount, foodDate } from '@/lib/food-display';
import { Text } from '@/components/foodguard/ThemedNative';
import { useCallback } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { Action, Heading, PageBody, Panel, Pending, human, s, useResource } from '@/components/foodguard/DonorUI';

type RequestDetail = { donationId: string; deliveryId: string; status: string; deliveryStatus: string; quantity: string; unit: string; createdAt: string };
export default function DonorRequest() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequestDetailScreen key={id} id={id} />;
}
function RequestDetailScreen({ id }: { id: string }) {
  const { request } = useAuth();
  const item = useResource(useCallback(() => request<{ data: RequestDetail }>('/v1/requests/' + encodeURIComponent(id)), [request, id]), true);
  const row = item.value?.data;
  const deliveryId = row?.deliveryId;
  const delivery = useResource(useCallback(() => deliveryId ? request<{ data: { status: string; description?: string; quantity: string; unit: string } }>('/v1/deliveries/' + encodeURIComponent(deliveryId)) : Promise.resolve(undefined), [request, deliveryId]), true);
  useWorkflowRefresh(() => { item.retry(); delivery.retry(); });
  return <PageBody><Action title="← Back to requests" onPress={() => router.back()} /><Heading title="Request details" subtitle="" />
    {!row ? <Pending {...item} /> : <>{!!item.error && <Pending {...item} />}{delivery.value && <Panel title="Food details"><Text style={s.heading}>{delivery.value.data.description || 'Food donation'}</Text><Text style={s.copy}>{foodAmount(delivery.value.data.quantity, delivery.value.data.unit)}</Text></Panel>}{!!delivery.error && <Pending {...delivery} />}
      <Panel title={row.status === 'ACCEPTED' ? 'Reserved food' : 'Food request'}><Text style={s.copy}>Food quantity: {foodAmount(row.quantity, row.unit)}</Text><Text style={s.copy}>Requested: {foodDate(row.createdAt)}</Text><Text style={s.copy}>Request acceptance: {human(row.status)}</Text><Text style={s.copy}>Delivery assignment: {human(delivery.value?.data.status ?? row.deliveryStatus)}</Text><Action title="View delivery" onPress={() => router.push({ pathname: '/donor/delivery', params: { id: row.deliveryId } })} /><Action title="View donation" onPress={() => router.push({ pathname: '/donor/detail', params: { id: row.donationId } })} /></Panel></>}
  </PageBody>;
}
