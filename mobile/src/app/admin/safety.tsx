import { foodAmount } from '@/lib/food-display';
import { Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';

import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { Action, FoodPhoto, Heading, PageBody, Panel, Pending, human, s, useResource } from '@/components/foodguard/DonorUI';
type Delivery = { id: string; description: string; category: string; quantity: string; unit: string; status: string; donorName: string | null; volunteerName: string | null; photoId?: string | null };
type Page = { data: Delivery[]; nextCursor: string | null };
export default function SafetyReview() {
  const { request } = useAuth();
  const list = useResource(useCallback(() => request<Page>('/v1/deliveries?view=review&limit=12'), [request]));
  const [moreRows, setMoreRows] = useState<Delivery[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const next = cursor === undefined ? list.value?.nextCursor : cursor;
  const rows = [...(list.value?.data ?? []), ...moreRows];
  const more = async () => {
    if (!next || busy) return; setBusy(true); setError('');
    try { const page = await request<Page>('/v1/deliveries?view=review&limit=12&cursor=' + encodeURIComponent(next)); setMoreRows(previous => { const ids = new Set([...(list.value?.data ?? []), ...previous].map(row => row.id)); return [...previous, ...page.data.filter(row => !ids.has(row.id))]; }); setCursor(page.nextCursor); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load deliveries.'); }
    finally { setBusy(false); }
  };
  return <PageBody><Heading title="Safety review" subtitle="Deliveries requiring review." />{!list.value ? <Pending {...list} /> : <>{!rows.length ? <Panel compact title="No deliveries in this view" /> : rows.map(row => <Panel key={row.id}>{row.photoId ? <FoodPhoto id={row.photoId} /> : null}<Text style={s.heading}>{row.description}</Text><Text style={s.copy}>{human(row.category)} · {foodAmount(row.quantity, row.unit)}</Text><Text style={s.copy}>{human(row.status)}</Text><Text style={s.copy}>Donor: {row.donorName || 'Unavailable'}</Text><Text style={s.copy}>Volunteer: {row.volunteerName || 'Awaiting assignment'}</Text><Action title="View delivery" onPress={() => router.push({ pathname: '/admin/delivery', params: { id: row.id } })} /></Panel>)}{!!error && <Text style={s.error}>{error}</Text>}<View>{next && <Action title={busy ? 'Loading…' : 'More'} disabled={busy} onPress={() => void more()} />}</View></>}</PageBody>;
}
