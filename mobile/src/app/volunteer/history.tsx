import { Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { router, useLocalSearchParams } from 'expo-router';
import { Action, PageBody, Panel, Pending, s, useResource, type Page } from '@/components/foodguard/DonorUI';
import { isActiveVolunteerDelivery } from '@/lib/live-location';
import { VolunteerCard, type VolunteerJob } from '@/components/foodguard/VolunteerUI';

export default function History() {
  const { request } = useAuth();
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<'history' | 'review'>(params.view === 'review' ? 'review' : 'history');
  const list = useResource(useCallback(() => request<Page<VolunteerJob>>('/v1/deliveries?view=' + view + '&limit=12'), [request, view]));
  const [extra, setExtra] = useState<VolunteerJob[]>([]);
  const [next, setNext] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const more = async () => { const cursor = next === undefined ? list.value?.nextCursor : next; if (!cursor || busy) return; setBusy(true); setError(''); try { const page = await request<Page<VolunteerJob>>('/v1/deliveries?view=' + view + '&limit=12&cursor=' + encodeURIComponent(cursor)); setExtra(previous => [...previous, ...page.data]); setNext(page.nextCursor); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load more deliveries.'); } finally { setBusy(false); } };
  return <PageBody><Text style={s.kicker}>VOLUNTEER WORKSPACE</Text><Text style={s.copy}>Review completed, rejected, and cancelled assignments.</Text><View style={s.row}>{([['history', 'History'], ['review', 'Safety review']] as const).map(([value, label]) => <Action key={value} title={label + (value === view ? ' ✓' : '')} disabled={busy} onPress={() => { setView(value); setExtra([]); setNext(undefined); }} />)}</View>{!list.value ? <Pending {...list} /> : [...list.value.data, ...extra].length ? [...list.value.data, ...extra].map(job => <VolunteerCard key={job.id} job={job} onPress={isActiveVolunteerDelivery(job.status) ? () => router.push({ pathname: '/volunteer/delivery', params: { id: job.id } } as never) : undefined} />) : <Panel title="No deliveries in this view" />}{!!error && <Text style={s.error}>{error}</Text>}{(next === undefined ? list.value?.nextCursor : next) && <Action title={busy ? 'Loading…' : 'Load more'} disabled={busy} onPress={() => void more()} />}</PageBody>;
}
