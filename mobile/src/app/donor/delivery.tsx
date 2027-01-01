import { ParticipantTracking, TrackingLoading, TrackingSection } from '@/components/foodguard/ParticipantTracking';
import { foodAmount, foodDate } from '@/lib/food-display';
import { Text } from '@/components/foodguard/ThemedNative';
import { useCallback } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { ContactActions } from '@/components/foodguard/ContactActions';
import { Action, Panel, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';

type Delivery = { id: string; donationId?: string; description?: string; category?: string; quantity: string; unit: string; status: string; progressStatus?: string; pickupLat?: number; pickupLng?: number; dropoffLat?: number; dropoffLng?: number; pickupAddress?: string; dropoffAddress?: string; donorName?: string | null; recipientName?: string | null; recipientContact?: string | null; volunteer?: { displayName: string | null } | null; holdReason?: string | null; progress?: { label: string; steps: { id: string; label: string; state: string; timestamp: string | null }[] } };
type Incident = { id: string; severity: string; status: string; cause: string; createdAt: string };
export default function DonorDelivery() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DeliveryDetail key={id} id={id} />;
}
function DeliveryDetail({ id }: { id: string }) {
  const { request } = useAuth();
  const path = '/v1/deliveries/' + encodeURIComponent(id);
  const detail = useResource(useCallback(() => request<{ data: Delivery }>(path), [request, path]), true, path);
  const alerts = useResource(useCallback(() => request<Page<Incident>>(path + '/alerts'), [request, path]), true);
  useWorkflowRefresh(() => { detail.retry(); alerts.retry(); });
  const d = detail.value?.data.id === id ? detail.value.data : undefined;
  return !d ? <TrackingLoading {...detail} /> : <ParticipantTracking delivery={d} path={path}>
      {d.status === 'HOLD' && <Text style={s.error}>On hold{d.holdReason ? ': ' + d.holdReason : '.'} Safety review and an authorized resolution are required before transport can resume.</Text>}
      {d.status === 'AWAITING_CLAIM' && <Text style={s.copy}>Waiting for a volunteer to claim this delivery.</Text>}

      <TrackingSection title="Food details"><Text style={s.heading}>{d.description || 'Food donation'}</Text><Text style={s.copy}>{foodAmount(d.quantity, d.unit)}{d.category ? ' · ' + human(d.category) : ''}</Text>{d.donationId && <Action title="View donation and audit history" onPress={() => router.push({ pathname: '/donor/detail', params: { id: d.donationId! } })} />}</TrackingSection>
      <TrackingSection title="Pickup and destination"><Text style={s.heading}>Pickup · {d.donorName || 'Donor'}</Text><Text style={s.copy}>{d.pickupAddress || 'Address unavailable'}</Text><Text style={s.heading}>Destination · {d.recipientName || 'Recipient'}</Text><Text style={s.copy}>{d.dropoffAddress || 'Address unavailable'}</Text><ContactActions name={d.recipientName || 'recipient'} phone={d.recipientContact} /></TrackingSection>
      <Panel compact title="Delivery alerts">{!alerts.value ? <Pending {...alerts} /> : alerts.value.data.length ? alerts.value.data.map(a => <Text key={a.id} style={s.copy}>{human(a.severity)} · {human(a.status)} · {human(a.cause)} · {foodDate(a.createdAt)}</Text>) : <Text style={s.copy}>No active alerts.</Text>}{!!alerts.error && <Pending {...alerts} />}</Panel>
  </ParticipantTracking>;
}
