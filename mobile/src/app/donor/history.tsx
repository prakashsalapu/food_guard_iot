import { Pressable, ScrollView, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Modal } from 'react-native';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme } from '@/constants/native-theme';
import { useAuth } from '@/lib/auth';
import { categories } from '@/lib/donation-validation';
import { donorDonationPath } from '@/lib/donor-list';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { mergeNotificationPages } from '@/lib/routes';
import { InlineSelect } from '@/components/foodguard/InlineSelect';
import { FoodDisplayCard } from '@/components/foodguard/OrphanageFood';
import { Action, Heading, PageBody, Panel, Pending, human, s, useResource, type Lot, type Page } from '@/components/foodguard/DonorUI';
const statuses = ['', 'AVAILABLE', 'RESERVED', 'IN_DELIVERY', 'DISTRIBUTED', 'REJECTED', 'CANCELLED', 'EXPIRED'];
export default function DonationList() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  const { dark } = useFoodguardAppearance();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState(''), [category, setCategory] = useState('');
  useEffect(() => { const timer = setTimeout(() => setSearch(draft.trim()), 350); return () => clearTimeout(timer); }, [draft]);
  const path = donorDonationPath({ search, status, category });
  return <PageBody><Heading title={view === 'donations' ? 'My donations' : 'Donation history'} subtitle="Review your food donations and their progress." />
    <View style={{ flexDirection:'row', alignItems:'center', gap:10 }}><View style={[s.input, { flex:1, flexDirection:'row', alignItems:'center', paddingHorizontal:12, gap:8 }]}><Feather name="search" size={19} color={dark ? darkTheme.secondary : '#52665a'} /><TextInput accessibilityLabel="Search donations" placeholder="Search donations" style={{ flex:1, minHeight:46, color:dark ? darkTheme.text : '#172b20', backgroundColor:'transparent' }} value={draft} maxLength={200} onChangeText={setDraft} onSubmitEditing={() => setSearch(draft.trim())} /></View><Pressable accessibilityRole="button" accessibilityLabel="Filter donations" onPress={() => setFiltersOpen(true)} style={{ width:48, height:48, borderRadius:12, borderWidth:1, borderColor:dark ? darkTheme.border : '#cbd8ce', backgroundColor:dark ? darkTheme.elevated : '#fff', alignItems:'center', justifyContent:'center' }}><Feather name="sliders" size={20} color={dark ? darkTheme.accent : '#15803d'} /></Pressable></View>
    <Action title="Create donation" onPress={() => router.push('/donor/create')} />
    <Modal transparent animationType="slide" visible={filtersOpen} onRequestClose={() => setFiltersOpen(false)}><View style={{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(0, 0, 0, 0.65)'}}><Pressable accessibilityLabel="Close filters" onPress={() => setFiltersOpen(false)} style={{flex:1}}/><View style={{backgroundColor:dark ? '#1C1C1E' : '#fff',borderTopLeftRadius:24,borderTopRightRadius:24,padding:20,gap:14}}><View style={{flexDirection:'row',alignItems:'center'}}><Text style={[s.heading,{flex:1}]}>Filter donations</Text><Pressable accessibilityRole="button" accessibilityLabel="Close filters" onPress={() => setFiltersOpen(false)} style={{padding:8}}><Feather name="x" size={20} color={dark ? darkTheme.text : '#172b20'} /></Pressable></View><ScrollView style={{maxHeight:360}} contentContainerStyle={{gap:12}}><InlineSelect label="Category" value={category} options={[{ value:'', label:'All categories' }, ...categories.map(value => ({ value, label:human(value) }))]} onChange={setCategory}/><Text style={s.copy}>Status</Text><View style={s.row}>{statuses.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected:status === value }} onPress={() => setStatus(value)} style={{minHeight:40,paddingHorizontal:11,justifyContent:'center',borderRadius:20,borderWidth:1,borderColor:status === value ? '#15803d' : '#cbd8ce',backgroundColor:status === value ? '#e8f4e6' : '#fff'}}><Text style={{color:status === value ? '#14532d' : '#52665a',fontFamily:'Inter-SemiBold',fontSize:12}}>{value ? human(value) : 'All statuses'}</Text></Pressable>)}</View></ScrollView><Action title="Clear filters" onPress={() => { setDraft(''); setSearch(''); setStatus(''); setCategory(''); }} /><Action title="Show donations" onPress={() => setFiltersOpen(false)} /></View></View></Modal>
    <DonationResults key={path} path={path} />
  </PageBody>;
}
function DonationResults({ path }: { path: string }) {
  const { request } = useAuth();
  const [extra, setExtra] = useState<Lot[]>([]), [cursor, setCursor] = useState<string | null | undefined>(), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const list = useResource(useCallback(() => request<Page<Lot>>(path), [path, request]), true);
  useEffect(() => () => { generation.current++; }, []);
  useWorkflowRefresh(() => { generation.current++; setExtra([]); setCursor(undefined); setBusy(false); list.retry(); });
  const more = async () => {
    const next = cursor === undefined ? list.value?.nextCursor : cursor; if (!next || busy) return;
    const expected = generation.current; setBusy(true); setError('');
    try { const page = await request<Page<Lot>>(path + '&cursor=' + encodeURIComponent(next)); if (expected === generation.current) { setExtra(previous => [...previous, ...page.data]); setCursor(page.nextCursor); } }
    catch (e) { if (expected === generation.current) setError(e instanceof Error ? e.message : 'Could not load more donations.'); }
    finally { if (expected === generation.current) setBusy(false); }
  };
  const rows = mergeNotificationPages(list.value?.data ?? [], extra), next = cursor === undefined ? list.value?.nextCursor : cursor;
  return <>{!list.value ? <Pending {...list} /> : <>{!!list.error && <Pending {...list} />}{rows.length ? rows.map(lot => <FoodDisplayCard key={lot.id} lot={lot} onPress={() => router.push({ pathname: '/donor/detail', params: { id: lot.id } })} />) : <Panel title="No donations found"><Text style={s.copy}>Published donations matching your filters appear here.</Text></Panel>}</>}{!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}{next && <Action title={busy ? 'Loading...' : 'Load more'} disabled={busy} onPress={() => void more()} />}</>;
}
