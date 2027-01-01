import { foodAmount } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';

import { router, useLocalSearchParams } from 'expo-router';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useAuth } from '@/lib/auth';
import { Action, PageBody, Panel, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';

type Job = { id: string; description?: string; status: string; quantity: string; unit: string; donorName?: string | null; volunteerName?: string | null };
export default function Deliveries() {
  const { request } = useAuth();
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<'tracking' | 'history' | 'review'>(params.view === 'history' || params.view === 'review' ? params.view : 'tracking');
  const [extra, setExtra] = useState<Job[]>([]);
  const [next, setNext] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useResource(useCallback(() => request<Page<Job>>('/v1/deliveries?view=' + view + '&limit=12'), [request, view]));
  const more = async () => {
    const cursor = next === undefined ? list.value?.nextCursor : next;
    if (!cursor || busy) return;
    setBusy(true); setError('');
    try { const page = await request<Page<Job>>('/v1/deliveries?view=' + view + '&limit=12&cursor=' + encodeURIComponent(cursor)); setExtra(previous => [...previous, ...page.data]); setNext(page.nextCursor); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load more deliveries.'); }
    finally { setBusy(false); }
  };
  return <PageBody>
    <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: '#dfe7df' }}>{([['tracking', 'Active'], ['history', 'History'], ['review', 'Safety review']] as const).map(([v, label]) => <Pressable key={v} accessibilityRole="tab" accessibilityState={{ selected: v === view, disabled: busy }} disabled={busy} onPress={() => { setExtra([]); setNext(undefined); setError(''); setView(v); }} style={{ flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderBottomWidth: v === view ? 2 : 0, borderBottomColor: '#15803d' }}><Text style={{ color: v === view ? '#15803d' : '#5f7066', fontFamily: 'Inter-SemiBold', fontSize: 14 }}>{label}</Text></Pressable>)}</View>
    {!list.value ? <Pending {...list} /> : [...list.value.data, ...extra].length ? [...list.value.data, ...extra].map(row => <Panel key={row.id} title={row.description || 'Food donation'}><Text style={s.copy}>{foodAmount(row.quantity, row.unit)} · {human(row.status)}</Text><Text style={s.copy}>Donor: {row.donorName || 'Unavailable'}</Text><Text style={s.copy}>Volunteer: {row.volunteerName || 'Awaiting assignment'}</Text><Action title="View delivery" onPress={() => router.push({ pathname: '/orphanage/delivery', params: { id: row.id } })} /></Panel>) : <View style={{ alignItems: 'center', paddingVertical: 50, gap: 18 }}><View style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#f4f6f4' }}><Feather name="inbox" size={20} color="#15803d" /></View><Text style={s.heading}>No deliveries in this view</Text></View>}
    {!!error && <Text style={s.error}>{error}</Text>}{(next === undefined ? list.value?.nextCursor : next) && <Action title={busy ? 'Loading…' : 'Load more'} disabled={busy} onPress={() => void more()} />}
  </PageBody>;
}
