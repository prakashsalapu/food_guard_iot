import { foodDate } from '@/lib/food-display';
import { Pressable, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useRef, useState } from 'react';

import { Feather } from '@/components/foodguard/ThemedFeather';
import { DiscoveryRadar } from '@/components/foodguard/DiscoveryRadar';
import { useFoodguardAppearance } from '@/lib/appearance';
import DateTimePicker from '@react-native-community/datetimepicker';
import { NativeApiError, useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { Action, PageBody, Panel, Pending, human, s, type Page } from '@/components/foodguard/DonorUI';
import { FoodCard, RefreshResults, type NearbyLot } from '@/components/foodguard/OrphanageFood';

export default function Nearby() {
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [rows, setRows] = useState<NearbyLot[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('');
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [radius, setRadius] = useState('5000');
  const [after, setAfter] = useState<Date>();
  const [picker, setPicker] = useState<'date' | 'time'>();
  const [applied, setApplied] = useState({ category: '', unit: '', minimum: '', maximum: '', radius: '5000', after: '' });
  const latest = useRef(0);
  const discover = useCallback(async (filter = applied) => {
    const version = ++latest.current;
    setBusy(true); setError('');
    try {
      let cursor: string | null = null;
      const all: NearbyLot[] = [];
      do {
        const params = new URLSearchParams({ radiusM: filter.radius });
        if (filter.category) params.set('category', filter.category);
        if (filter.unit) params.set('unit', filter.unit);
        if (filter.minimum) params.set('minQuantity', filter.minimum);
        if (filter.maximum) params.set('maxQuantity', filter.maximum);
        if (filter.after) params.set('useByAfter', filter.after);
        if (cursor) params.set('cursor', cursor);
        const page: Page<NearbyLot> = await request('/v1/donations?' + params.toString());
        all.push(...page.data); cursor = page.nextCursor;
      } while (cursor);
      all.sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
      if (version === latest.current) setRows(all);
    } catch (e) { if (version === latest.current) { if (e instanceof NativeApiError && [401, 403].includes(e.status)) setRows(undefined); setError(e instanceof Error ? e.message : 'Unable to load nearby food.'); } }
    finally { if (version === latest.current) setBusy(false); }
  }, [request, applied]);
  useWorkflowRefresh(() => { void discover(); }, !!rows);
  const visible = rows?.filter(lot => [lot.description, lot.category, ...(lot.foodTags ?? [])].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const apply = () => {
    const quantity = /^\d{1,9}(\.\d{1,3})?$/;
    if (!Number.isFinite(Number(radius)) || Number(radius) <= 0 || Number(radius) > 5000 || (minimum && (!quantity.test(minimum) || Number(minimum) <= 0)) || (maximum && (!quantity.test(maximum) || Number(maximum) <= 0)) || (minimum && maximum && Number(minimum) > Number(maximum))) { setError('Use a radius up to 5 km and positive quantities with a maximum at least as large as the minimum.'); return; }
    const next = { category, unit, minimum, maximum, radius, after: after?.toISOString() ?? '' };
    setApplied(next); setFiltersOpen(false); void discover(next);
  };
  return <PageBody>
    <View style={{ gap: 8 }}><Text style={[s.kicker, { color: '#15803d' }]}>ORPHANAGE WORKSPACE</Text><View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}><Feather name="map-pin" size={16} color="#15803d" /><Text style={[s.copy, { flex: 1 }]}>Discover donations within 5 km of your registered location</Text></View></View>
    {(!rows && !error) ? <View accessibilityLiveRegion="polite" style={{ minHeight: 430, alignItems: 'center', justifyContent: 'center', paddingTop: 35, paddingBottom: 20 }}>
      <DiscoveryRadar searching={busy} dark={dark} />
      <Text accessibilityRole="header" style={{ fontFamily: 'Jakarta-Bold', fontSize: 20, letterSpacing: -0.5, textAlign: 'center', color: '#172b20' }}>{busy ? 'Searching nearby' : 'Find food near you'}</Text><Text style={[s.copy, { maxWidth: 360, marginTop: 10, marginBottom: 22, lineHeight: 23, textAlign: 'center' }]}>{busy ? 'Looking for available donations around your location.' : 'Discover available surplus food from donors around your location.'}</Text><Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => { void discover(); }} style={{ width: '100%', maxWidth: 340, minHeight: 50, borderRadius: 11, backgroundColor: '#087043', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}><Feather name="target" size={18} color="#fff" /><Text style={{ color: '#fff', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>{busy ? 'Searching...' : 'Discover Nearby Food'}</Text></Pressable>
    </View> : <>
      <Text style={s.kicker}>YOUR LOCAL COMMUNITY</Text><Text style={s.heading}>Available nearby</Text><Text style={s.copy}>{visible?.length ?? 0} {visible?.length === 1 ? 'donation' : 'donations'} found</Text>
      <TextInput accessibilityLabel="Search loaded donations" placeholder="Description, category or tag" value={search} onChangeText={setSearch} style={s.input} />
      <Action title={filtersOpen ? 'Close filters' : 'Filters'} onPress={() => setFiltersOpen(!filtersOpen)} />
      {filtersOpen && <Panel title="Filter donations"><Text style={s.copy}>Category</Text><View style={s.row}>{['', 'COOKED', 'BAKERY', 'PRODUCE', 'VEGETABLES', 'FRUITS', 'GRAINS', 'DAIRY', 'PREPARED_MEALS', 'BAKED_GOODS', 'CANNED_FOODS', 'BEVERAGES', 'SNACKS', 'OTHER'].map(value => <Action key={value} title={(value ? human(value) : 'All categories') + (category === value ? ' ✓' : '')} onPress={() => setCategory(value)} />)}</View><Text style={s.copy}>Search radius (metres)</Text><TextInput accessibilityLabel="Search radius (metres)" style={s.input} value={radius} onChangeText={setRadius} keyboardType="decimal-pad" /><Text style={s.copy}>Unit</Text><View style={s.row}>{['', 'SERVING', 'KG'].map(value => <Action key={value} title={(value ? human(value) : 'All units') + (unit === value ? ' ✓' : '')} onPress={() => setUnit(value)} />)}</View><Text style={s.copy}>Minimum quantity</Text><TextInput accessibilityLabel="Minimum quantity" style={s.input} value={minimum} onChangeText={setMinimum} keyboardType="decimal-pad" /><Text style={s.copy}>Maximum quantity</Text><TextInput accessibilityLabel="Maximum quantity" style={s.input} value={maximum} onChangeText={setMaximum} keyboardType="decimal-pad" /><Text style={s.copy}>Use-by after</Text><Action title={after ? foodDate(after) : 'Choose time'} onPress={() => setPicker('date')} />{after && <Action title="Clear use-by" onPress={() => setAfter(undefined)} />}{picker && <DateTimePicker value={after ?? new Date()} mode={picker} onChange={(event, value) => { const current = picker; setPicker(undefined); if (event.type === 'set' && value) { setAfter(value); if (current === 'date') setPicker('time'); } }} />}<Action title="Apply filters" disabled={busy} onPress={apply} /><Action title="Clear filters" disabled={busy} onPress={() => { const next = { category: '', unit: '', minimum: '', maximum: '', radius: '5000', after: '' }; setCategory(''); setUnit(''); setMinimum(''); setMaximum(''); setRadius('5000'); setAfter(undefined); setSearch(''); setApplied(next); void discover(next); }} /></Panel>}
      <RefreshResults disabled={busy} onPress={() => void discover()} />
      {!!error && <Pending error={error} retry={() => void discover()} />}
      {visible?.length ? visible.map(lot => <FoodCard key={lot.id} lot={lot} />) : rows && (rows.length === 0 && !search.trim() && !applied.category && !applied.unit && !applied.minimum && !applied.maximum && applied.radius === '5000' && !applied.after ? <Panel title="No donations nearby"><Text style={s.copy}>There are no eligible food donations within 5 km right now. Please check again later.</Text></Panel> : <Text style={s.copy}>No matching donations. Check your filters and registered location.</Text>)}
    </>}
  </PageBody>;
}
