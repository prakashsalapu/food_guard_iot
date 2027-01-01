import { foodAmount } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useRef, useState } from 'react';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { reservationPath, type ReservationView } from '@/lib/reservation-view';
import { mergeNotificationPages } from '@/lib/routes';
import { Action, FoodPhoto, Heading, PageBody, Panel, Pending, human, s, useResource, type Page } from './DonorUI';

type Row = { id: string; deliveryId: string; quantity: string; unit: string; status: string; createdAt: string; description: string; category: string; photoId?: string | null; donorName?: string | null; pickupLocality?: string | null };
export function ReservationList({ view }: { view: ReservationView }) {
  const [status, setStatus] = useState('');
  return <ReservationListContent key={view + ':' + status} view={view} status={status} setStatus={setStatus} />;
}
function ReservationListContent({ view, status, setStatus }: { view: ReservationView; status: string; setStatus: (value: string) => void }) {
  const { request } = useAuth();
  const [extra, setExtra] = useState<Row[]>([]);
  const [next, setNext] = useState<string | null>();
  const [moreError, setMoreError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const path = reservationPath(view, status);
  const list = useResource(useCallback(() => request<Page<Row>>(path), [request, path]), true);
  const reset = () => { generation.current++; setExtra([]); setNext(undefined); setMoreError(''); };
  useWorkflowRefresh(() => { reset(); list.retry(); });
  const more = async () => {
    const cursor = next === undefined ? list.value?.nextCursor : next;
    if (!cursor || busy) return;
    const expected = generation.current; setBusy(true); setMoreError('');
    try { const page = await request<Page<Row>>(path + '&cursor=' + encodeURIComponent(cursor)); if (generation.current === expected) { setExtra(previous => [...previous, ...page.data]); setNext(page.nextCursor); } }
    catch (e) { if (generation.current === expected) setMoreError(e instanceof Error ? e.message : 'Could not load more requests.'); }
    finally { setBusy(false); }
  };
  const rows = mergeNotificationPages(list.value?.data ?? [], extra);
  return <PageBody><Heading title={view === 'allocated' ? 'Allocated donations' : view === 'history' ? 'Donation history' : 'My requests'} subtitle={view === 'allocated' ? 'Your active food reservations.' : 'The first eligible food request reserves the entire donation automatically.'} />
    {view !== 'allocated' && <View style={s.row}>{[['', 'All requests'], ['ACCEPTED', 'Accepted'], ['CANCELLED', 'Cancelled']].map(([value, label]) => <Action key={label} title={label + (value === status ? ' ✓' : '')} disabled={busy} onPress={() => { reset(); setStatus(value); }} />)}</View>}
    {!list.value ? <Pending {...list} /> : <>{!!list.error && <Pending {...list} />}{rows.length ? rows.map(row => <Panel key={row.id}><View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>{row.photoId && <FoodPhoto id={row.photoId} style={{ width: 72, height: 72, borderRadius: 10 }} />}<View style={{ flex: 1, gap: 4 }}><Text style={s.heading}>{row.description || human(row.category)}</Text><Text style={s.copy}>{foodAmount(row.quantity, row.unit)} | {human(row.status)}</Text><Text style={s.copy}>Donor: {row.donorName || 'Unavailable'}</Text><Text style={s.copy}>{row.pickupLocality || 'Pickup locality unavailable'}</Text></View></View><View style={{ flexDirection: 'row', gap: 10 }}>{[['View Request', '/orphanage/request', row.id], ['Track Delivery', '/orphanage/delivery', row.deliveryId]].map(([title, pathname, id]) => <Pressable key={title} accessibilityRole="button" onPress={() => router.push({ pathname: pathname as '/orphanage/request' | '/orphanage/delivery', params: { id } })} style={{ flex: 1, minHeight: 44, borderRadius: 9, backgroundColor: title === 'Track Delivery' ? '#087043' : '#f4f6f4', justifyContent: 'center', alignItems: 'center' }}><Text style={{ fontFamily: 'Inter-SemiBold', fontSize: 12, color: title === 'Track Delivery' ? '#fff' : '#172b20' }}>{title}</Text></Pressable>)}</View></Panel>) : <Panel title="No matching requests"><Text style={s.copy}>Requests matching this view will appear here.</Text></Panel>}</>}
    {!!moreError && <Text style={s.error}>{moreError}</Text>}{(next === undefined ? list.value?.nextCursor : next) && <Action title={busy ? 'Loading…' : 'Load more'} disabled={busy} onPress={() => void more()} />}
  </PageBody>;
}
