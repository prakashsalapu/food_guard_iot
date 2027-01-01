import { foodAmount, foodDate } from '@/lib/food-display';
import { Pressable, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useState } from 'react';

import DateTimePicker from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { validRequirementInputs } from '@/lib/orphanage-requirements';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { Action, PageBody, Panel, Pending, human, s, useResource } from './DonorUI';
import { InlineSelect } from './InlineSelect';

const categories = ['COOKED', 'BAKERY', 'PRODUCE', 'VEGETABLES', 'FRUITS', 'GRAINS', 'DAIRY', 'PREPARED_MEALS', 'BAKED_GOODS', 'CANNED_FOODS', 'BEVERAGES', 'SNACKS', 'OTHER'];
const statuses = ['', 'PENDING', 'ACCEPTED', 'IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'EXPIRED'];
type Requirement = { id: string; category: string; quantity: string; unit: string; description: string; urgent: boolean; status: string; requiredBy: string; address: string | null; lat?: number | null; lng?: number | null; donorName?: string | null; reservationId: string | null };
type Profile = { address: string | null; servicePoint: { lat: number; lng: number } };
export function Requirements() {
  const { requirement } = useLocalSearchParams<{ requirement?: string }>();
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [editing, setEditing] = useState<Requirement>();
  const [category, setCategory] = useState('COOKED');
  const [unit, setUnit] = useState('SERVING');
  const [quantity, setQuantity] = useState('');
  const [description, setDescription] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [date, setDate] = useState<Date>();
  const [picker, setPicker] = useState<'date' | 'time'>();
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [selected, setSelected] = useState<string | undefined>(requirement);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const params = new URLSearchParams({ sort: 'latest' });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  const cursor = cursors[cursors.length - 1]; if (cursor) params.set('cursor', cursor);
  const path = '/v1/food-requirements?' + params.toString();
  const rows = useResource(useCallback(() => request<{ data: Requirement[]; nextCursor: string | null }>(path), [request, path]));
  useWorkflowRefresh(() => rows.retry());
  useEffect(() => {
    const deadlines = (rows.value?.data ?? []).map(row => Date.parse(row.requiredBy)).filter(value => Number.isFinite(value) && value > now);
    if (!deadlines.length) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.min(...deadlines) - Date.now(), 2147483647));
    return () => clearTimeout(timer);
  }, [rows.value, now]);
  const profile = useResource(useCallback(() => request<{ data: Profile }>('/v1/me/profile'), [request]));
  const selectedRow = useResource(useCallback(() => selected ? request<{ data: Requirement[] }>('/v1/food-requirements?id=' + encodeURIComponent(selected)) : Promise.resolve(undefined), [request, selected]));
  const detail = selectedRow.value?.data[0];
  const reservationId = detail?.reservationId;
  const reservation = useResource(useCallback(() => reservationId ? request<{ data: { donationId: string; deliveryId: string; status: string; deliveryStatus: string } }>('/v1/requests/' + encodeURIComponent(reservationId)) : Promise.resolve(undefined), [request, reservationId]));
  function reset(row?: Requirement) { setEditing(row); setCategory(row?.category ?? 'COOKED'); setUnit(row?.unit ?? 'SERVING'); setQuantity(row?.quantity ?? ''); setDescription(row?.description ?? ''); setUrgent(row?.urgent ?? false); setDate(row ? new Date(row.requiredBy) : undefined); setMessage(''); }
  async function save() {
    if (busy) return;
    const p = profile.value?.data;
    const hasEditedLocation = editing?.address && editing.lat != null && editing.lng != null;
    const address = hasEditedLocation ? editing.address : p?.address;
    const location = hasEditedLocation ? { lat: editing.lat!, lng: editing.lng! } : p?.servicePoint;
    if (!address || !location) { setMessage('Select and confirm a delivery location in your profile.'); return; }
    if (!validRequirementInputs(quantity, unit, date, Date.now()) || !date) { setMessage('Enter a valid quantity and future needed-by time.'); return; }
    setBusy(true); setMessage('');
    try { await request('/v1/food-requirements' + (editing ? '/' + encodeURIComponent(editing.id) : ''), { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category, quantity, unit, description, urgent, address, location, requiredBy: date.toISOString() }) }); reset(); rows.retry(); setMessage(editing ? 'Food request updated.' : 'Food request published.'); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Could not save food request.'); }
    finally { setBusy(false); }
  }
  async function cancel(id: string) {
    setBusy(true); setMessage('');
    try { await request('/v1/food-requirements/' + encodeURIComponent(id) + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); rows.retry(); setMessage('Food request cancelled.'); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Could not cancel food request.'); }
    finally { setBusy(false); }
  }
  const labelStyle = { ...s.copy, color: '#172b20', fontFamily: 'Inter-SemiBold' };
  return <PageBody><View style={{ gap: 8 }}><Text style={s.copy}>Create and track your food requirements.</Text><Action title="Reservation history" onPress={() => router.push('/orphanage/history')} /></View>
    <Panel title={editing ? 'Edit food request' : 'Create Food Request'}><Text style={s.copy}>Let nearby donors know what food you need.</Text><InlineSelect emphasized label="Food type *" value={category} options={categories.map(value => ({ value, label: human(value) }))} onChange={setCategory} />
      <View style={{ flexDirection: 'row', gap: 12 }}><View style={{ flex: 1, gap: 5 }}><Text style={labelStyle}>Required quantity *</Text><TextInput accessibilityLabel="Required quantity" style={s.input} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" /></View><View style={{ flex: 1 }}><InlineSelect emphasized label="Unit *" value={unit} options={[{ value: 'SERVING', label: 'Serving' }, { value: 'KG', label: 'Kilograms' }]} onChange={setUnit} /></View></View>
      <Text style={labelStyle}>Required by *</Text><Pressable accessibilityRole="button" accessibilityLabel="Required by" onPress={() => setPicker('date')} style={[s.input, { justifyContent: 'center' }]}><Text style={[s.copy, { color: '#172b20' }]}>{date ? foodDate(date) : 'Select date and time'}</Text></Pressable>{picker && <DateTimePicker value={date ?? new Date()} mode={picker} onChange={(event, value) => { const next = picker; setPicker(undefined); if (event.type === 'set' && value) { setDate(value); if (next === 'date') setPicker('time'); } }} />}
      <Text style={labelStyle}>Request priority</Text><View style={{ flexDirection: 'row', gap: 12 }}>{([['Normal', false], ['Urgent', true]] as const).map(([label, value]) => <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: urgent === value }} onPress={() => setUrgent(value)} style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: urgent === value ? '#dceee1' : '#f4f6f4' }}><Text style={s.copy}>{label}</Text></Pressable>)}</View><Text style={labelStyle}>Additional instructions (optional)</Text><TextInput style={s.input} value={description} onChangeText={setDescription} maxLength={5000} multiline accessibilityLabel="Additional instructions" /><Text style={labelStyle}>Delivery location</Text><Text style={s.copy}>{profile.value?.data.address || 'Registered address unavailable'}</Text>{!!profile.error && <Pending {...profile} />}{!!message && <Text style={s.error}>{message}</Text>}<Action title={busy ? 'Saving…' : editing ? 'Save changes' : 'Publish Food Request'} disabled={busy || !profile.value} onPress={() => void save()} />{editing && <Action title="Cancel editing" onPress={() => reset()} />}
    </Panel>
    <Text style={s.heading}>Published requests</Text><Text style={s.copy}>Search requests</Text><TextInput accessibilityLabel="Search requests" style={s.input} value={draftSearch} onChangeText={setDraftSearch} placeholder="Category, organization or description" /><Action title="Search" onPress={() => { setCursors([undefined]); setSearch(draftSearch.trim()); }} /><InlineSelect label="Status" value={status} options={statuses.map(value => ({ value, label: value ? human(value) : 'All statuses' }))} onChange={value => { setCursors([undefined]); setStatus(value); }} />
    {selected && <Panel title="Request details">{!selectedRow.value ? <Pending {...selectedRow} /> : !detail ? <Text style={s.copy}>This request is unavailable in the current results.</Text> : <><Text style={s.heading}>{human(detail.category)} · {foodAmount(detail.quantity, detail.unit)}</Text><Text style={s.copy}>Status: {human(detail.status)}</Text><Text style={s.copy}>Required by: {foodDate(detail.requiredBy)}</Text><Text style={s.copy}>{detail.description}</Text><Text style={s.copy}>{detail.address}</Text>{detail.reservationId && (!reservation.value ? <Pending {...reservation} /> : <><Text style={s.copy}>Delivery: {human(reservation.value.data.deliveryStatus)}</Text><Action title="View delivery" onPress={() => router.push({ pathname: '/orphanage/delivery', params: { id: reservation.value!.data.deliveryId } })} /></>)}</>}<Action title="Close" onPress={() => setSelected(undefined)} /></Panel>}
    {!rows.value ? <Pending {...rows} /> : rows.value.data.length ? rows.value.data.map(row => <Panel key={row.id}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={s.heading}>Your food request</Text><Text style={{ color: row.urgent ? (dark ? '#ffb8b2' : '#991b1b') : (dark ? '#a0e5b7' : '#166534'), backgroundColor: row.urgent ? (dark ? '#512c2c' : '#fee2e2') : (dark ? '#1b4933' : '#dcfce7'), borderRadius: 20, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, fontFamily: 'Inter-SemiBold', fontSize: 11 }}>{row.urgent ? 'Urgent' : 'Normal'}</Text></View><Text style={s.heading}>Food required: {human(row.category)}</Text><View style={{ flexDirection: 'row', gap: 12 }}><View style={{ flex: 1, gap: 3 }}><Text style={s.copy}>Food type</Text><Text style={s.heading}>{human(row.category)}</Text></View><View style={{ flex: 1, gap: 3 }}><Text style={s.copy}>Quantity</Text><Text style={s.heading}>{foodAmount(row.quantity, row.unit)}</Text></View></View><View style={{ flexDirection: 'row', gap: 12 }}><View style={{ flex: 1, gap: 3 }}><Text style={s.copy}>Required by</Text><Text style={s.heading}>{foodDate(row.requiredBy)}</Text></View><View style={{ flex: 1, gap: 3 }}><Text style={s.copy}>Status</Text><Text style={{ alignSelf: 'flex-start', color: dark ? '#f0f4f1' : '#172b20', backgroundColor: dark ? (row.status === 'EXPIRED' ? '#512c2c' : '#242b26') : (row.status === 'EXPIRED' ? '#fee2e2' : '#f1f3f2'), borderRadius: 20, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 4, fontFamily: 'Inter-SemiBold', fontSize: 11 }}>{human(row.status)}</Text></View></View>{!!row.donorName && <Text style={s.copy}>Donor: {row.donorName}</Text>}{!!row.description && <Text style={s.copy}>{row.description}</Text>}<Pressable accessibilityRole="button" onPress={() => setSelected(row.id)} style={{ minHeight: 48, borderRadius: 9, backgroundColor: '#f4f6f4', justifyContent: 'center', alignItems: 'center' }}><Text style={{ fontFamily: 'Inter-SemiBold', fontSize: 12, color: '#172b20' }}>View details</Text></Pressable>{row.status === 'PENDING' && Date.parse(row.requiredBy) > now && <><Action title="Edit" onPress={() => reset(row)} /><Action title="Cancel request" disabled={busy} onPress={() => void cancel(row.id)} /></>}</Panel>) : <Panel title={search || status ? 'No matching requests' : 'No food requests'} />}
    {rows.value && (cursors.length > 1 || rows.value.nextCursor) && <View style={s.row}><Action title="Previous" disabled={cursors.length === 1} onPress={() => setCursors(current => current.slice(0, -1))} /><Action title="Next" disabled={!rows.value.nextCursor} onPress={() => { if (rows.value?.nextCursor) setCursors(current => [...current, rows.value!.nextCursor!]); }} /></View>}
  </PageBody>;
}
