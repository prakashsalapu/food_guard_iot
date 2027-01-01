import { foodAmount, foodDate } from '@/lib/food-display';
import { Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { Action, Heading, PageBody, Panel, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';
import { DonorRequirements } from '@/components/foodguard/DonorRequirements';
import { showDonorDiscovery } from '@/lib/workspace-navigation';

type Row = { id: string; deliveryId?: string; description?: string; quantity: string; unit: string; status: string; createdAt?: string; donorName?: string | null; volunteerName?: string | null };
export default function Activity() {
  const { view, requirement } = useLocalSearchParams<{ view?: string; requirement?: string }>();
  const [showAllocations, setShowAllocations] = useState(false);
  const requirementsEnabled = process.env.EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED === 'true';
  if (showDonorDiscovery(view, showAllocations)) return <DonorRequirements key={requirement ?? 'requests'} enabled={requirementsEnabled} onShowAllocations={() => setShowAllocations(true)} />;
  return <ActivityView key={view === 'tracking' ? 'tracking' : 'requests'} tracking={view === 'tracking'} />;
}
function ActivityView({ tracking }: { tracking: boolean }) {
  const { request } = useAuth();
  const [deliveryView, setDeliveryView] = useState<'tracking' | 'history' | 'review'>('tracking');
  const [status, setStatus] = useState('');
  const [extra, setExtra] = useState<Row[]>([]);
  const [next, setNext] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = tracking ? '/v1/deliveries?view=' + deliveryView + '&limit=12' : '/v1/requests?limit=12' + (status ? '&status=' + status : '');
  const list = useResource(useCallback(() => request<Page<Row>>(path), [request, path]), true, path);
  const resetPages = () => { setExtra([]); setNext(undefined); setError(''); };
  useWorkflowRefresh(() => { resetPages(); list.retry(); });
  const more = async () => {
    const cursor = next === undefined ? list.value?.nextCursor : next;
    if (!cursor || busy) return;
    setBusy(true); setError('');
    try { const page = await request<Page<Row>>(path + '&cursor=' + encodeURIComponent(cursor)); setExtra(previous => [...previous, ...page.data]); setNext(page.nextCursor); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load more results.'); }
    finally { setBusy(false); }
  };
  const rows = [...(list.value?.data ?? []), ...extra];
  return <PageBody><Heading title={tracking ? 'Delivery tracking' : 'Incoming food requests'} subtitle={tracking ? 'Follow assigned deliveries.' : 'Review allocations for your food lots.'} />
    <View style={s.row}>{tracking ? ([['tracking', 'Active'], ['history', 'History'], ['review', 'Safety review']] as const).map(([value, label]) => <Action key={value} title={label + (deliveryView === value ? ' ✓' : '')} disabled={busy} onPress={() => { resetPages(); setDeliveryView(value); }} />) : ([['', 'All requests'], ['ACCEPTED', 'Accepted'], ['CANCELLED', 'Cancelled']] as const).map(([value, label]) => <Action key={value} title={label + (status === value ? ' ✓' : '')} disabled={busy} onPress={() => { resetPages(); setStatus(value); }} />)}</View>
    {!list.value ? <Pending {...list} /> : rows.length ? rows.map(row => <Panel key={row.id} title={tracking ? row.description || 'Food donation' : 'Request · ' + human(row.status)}><Text style={s.copy}>{foodAmount(row.quantity, row.unit)} · {human(row.status)}</Text>{tracking ? <><Text style={s.copy}>Donor: {row.donorName || 'Unavailable'}</Text><Text style={s.copy}>Volunteer: {row.volunteerName || 'Awaiting assignment'}</Text><Action title="View delivery" onPress={() => router.push({ pathname: '/donor/delivery', params: { id: row.id } })} /></> : <><Text style={s.copy}>{row.createdAt ? foodDate(row.createdAt) : ''}</Text><Action title="View request" onPress={() => router.push({ pathname: '/donor/request', params: { id: row.id } })} />{row.deliveryId && <Action title="View delivery" onPress={() => router.push({ pathname: '/donor/delivery', params: { id: row.deliveryId! } })} />}</>}</Panel>) : <Panel title={tracking ? 'No deliveries in this view' : 'No matching requests'} />}
    {!!error && <Text style={s.error}>{error}</Text>}{(next === undefined ? list.value?.nextCursor : next) && <Action title={busy ? 'Loading…' : 'Load more'} disabled={busy} onPress={() => void more()} />}
  </PageBody>;
}
