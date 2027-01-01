import { createDeliveryMutationGate } from '@/lib/delivery-refresh';
import { RefreshResults } from '@/components/foodguard/OrphanageFood';
import { FoodDetailActionBar, FoodDetailSummary } from '@/components/foodguard/FoodDetailSummary';
import { foodAmount, foodDate } from '@/lib/food-display';
import { Pressable, ScrollView, Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useRef, useState } from 'react';
import { Modal } from 'react-native';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { DiscoveryRadar } from '@/components/foodguard/DiscoveryRadar';
import { useFoodguardAppearance } from '@/lib/appearance';
import { useAuth, NativeApiError } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { keepClaimKey } from '@/lib/claim-retry';
import { claimLocation, isActiveVolunteerDelivery } from '@/lib/live-location';
import { router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { Action, Panel, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';
import { Availability, VolunteerCard, type VolunteerJob } from '@/components/foodguard/VolunteerUI';

type TaskDetail = VolunteerJob & { permittedActions: string[]; availability?: string | null };
const deadlinePassed = (value: string) => Date.parse(value) <= Date.now();
export default function Tasks() {
  const { taskId } = useLocalSearchParams<{ taskId?: string }>();
  const { request, user, getSessionGeneration, isCurrentSession } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [startedManually, setStarted] = useState(false);
  const started = startedManually;
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [focused, setFocused] = useState<TaskDetail>();
  const key = useRef<{ id: string; value: string } | undefined>(undefined);
  const submitting = useRef(createDeliveryMutationGate());
  const profile = useResource(useCallback(() => request<{ data: { available: boolean } }>('/v1/me/profile'), [request]), true);
  const active = useResource(useCallback(() => request<Page<{ id: string; status: string }>>('/v1/deliveries?view=active&limit=1'), [request]), true);
  const chosen = useResource(useCallback(() => taskId ? request<{ data: TaskDetail }>('/v1/deliveries/' + encodeURIComponent(taskId)) : Promise.resolve(undefined), [request, taskId]));
  const tasks = useResource(useCallback(async () => {
    if (!started || !profile.value?.data.available) return undefined;
    const rows: VolunteerJob[] = []; let cursor: string | null = null;
    do { const page: Page<VolunteerJob> = await request('/v1/deliveries?view=nearby&limit=25' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')); rows.push(...page.data); cursor = page.nextCursor; } while (cursor);
    return rows.filter(row => row.id !== taskId).sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
  }, [started, profile.value?.data.available, request, taskId]), true);
  useWorkflowRefresh(() => { if (started) tasks.retry(); active.retry(); if (taskId) chosen.retry(); });
  const review = async (job: VolunteerJob) => {
    if (submitting.current.busy) return;
    const owner = user?.id, generation = getSessionGeneration();
    if (!owner || !isCurrentSession(owner, generation)) return;
    if (!submitting.current.acquire()) return; setBusy(true); setError('');
    try {
      const current = await request<Page<{ id: string; status: string }>>('/v1/deliveries?view=active&limit=1');
      if (!isCurrentSession(owner, generation)) return;
      active.replace(current);
      if (current.data.some(row => isActiveVolunteerDelivery(row.status))) throw new Error('Complete or safely close your current assignment before accepting another task.');
      const detail = await request<{ data: TaskDetail }>('/v1/deliveries/' + encodeURIComponent(job.id));
      if (!isCurrentSession(owner, generation)) return;
      if (detail.data.status !== 'AWAITING_CLAIM' || !detail.data.permittedActions.includes('claim') || deadlinePassed(detail.data.useBy)) throw new Error('This task is no longer available.');
      if (key.current?.id !== job.id) key.current = { id: job.id, value: Crypto.randomUUID() };
      setFocused(detail.data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not review delivery.'); tasks.retry(); }
    finally { submitting.current.release(); setBusy(false); }
  };
  const claim = async () => {
    if (!focused || submitting.current.busy || !key.current || key.current.id !== focused.id) return;
    const owner = user?.id, generation = getSessionGeneration();
    if (!owner || !isCurrentSession(owner, generation)) return;
    if (!submitting.current.acquire()) return; setBusy(true); setError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error('Allow location access before accepting a delivery.');
      await claimLocation(() => Location.getLastKnownPositionAsync({ maxAge: 15000, requiredAccuracy: 50 }), () => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
      if (!isCurrentSession(owner, generation)) return;
      await request('/v1/deliveries/' + encodeURIComponent(focused.id) + '/claim', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key.current.value }, body: '{}' });
      if (isCurrentSession(owner, generation)) { key.current = undefined; router.push({ pathname: '/volunteer/delivery', params: { id: focused.id } }); }
    } catch (e) {
      if (e instanceof NativeApiError && e.status === 409 && isCurrentSession(owner, generation)) {
        // A timed-out claim can have committed. Only the server's assignment
        // list can establish ownership; never replay a claim with a new key.
        try {
          const current = await request<Page<{ id: string; status: string }>>('/v1/deliveries?view=active&limit=1');
          if (!isCurrentSession(owner, generation)) return;
          active.replace(current);
          if (current.data.some(row => row.id === focused.id && isActiveVolunteerDelivery(row.status))) {
            key.current = undefined; setFocused(undefined);
            router.push({ pathname: '/volunteer/delivery', params: { id: focused.id } }); return;
          }
        } catch { /* Keep the conflict visible and refresh discovery below. */ }
      }
      if (e instanceof NativeApiError && !keepClaimKey(e.status)) key.current = { id: focused.id, value: Crypto.randomUUID() };
      if (isCurrentSession(owner, generation)) { setError(e instanceof Error ? e.message : 'Could not claim delivery.'); if (e instanceof NativeApiError && [403, 404, 409].includes(e.status)) { setFocused(undefined); tasks.retry(); chosen.retry(); active.retry(); } }
    } finally { submitting.current.release(); setBusy(false); }
  };
  const chosenData = chosen.value?.data;
  const selected = chosenData?.id === taskId ? chosenData : undefined;
  const current = active.value?.data.find(row => isActiveVolunteerDelivery(row.status));
  const searching = started && !!profile.value?.data.available && !tasks.value && !tasks.error;
  return <View style={{ flex: 1 }}><ScrollView screenBackground keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>{!taskId && <><View style={{ gap: 8 }}><Text style={s.copy}>Choose a nearby food pickup and help deliver it safely.</Text></View><Availability compact onChanged={profile.retry} /></>}
    {current && current.id !== taskId && <Panel title={current.status === 'HOLD' ? 'Your current delivery needs safety review' : 'You have a current delivery'}><Text style={s.copy}>Complete or safely close your current assignment before accepting another task.</Text><Action title="View current delivery" onPress={() => router.push({ pathname: '/volunteer/delivery', params: { id: current.id } })} /></Panel>}
    {!!error && !focused && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
    {taskId && <>{!selected ? <Pending {...chosen} /> : <><FoodDetailSummary food={{ ...selected, pickupAddress: undefined }} showSafety pickupFallback="Pickup location is shared after you accept." />{selected.availability ? <Panel title={selected.availability === 'ALREADY_ASSIGNED' ? 'Donation Already Assigned!' : 'Delivery unavailable'}><Text style={s.copy}>This delivery is no longer available. Explore other available tasks nearby.</Text><Action title="Find another task" onPress={() => { setStarted(true); router.setParams({ taskId: undefined }); }} /></Panel> : selected.status === 'AWAITING_CLAIM' && selected.permittedActions.includes('claim') && !current ? null : <Panel title="Task unavailable"><Text style={s.copy}>This task is not currently claimable. Check your availability and the declared use-by time.</Text>{current?.id === selected.id && <Action title="View delivery" onPress={() => router.push({ pathname: '/volunteer/delivery', params: { id: selected.id } })} />}</Panel>}</>}</>}
    {!taskId && (!profile.value ? <Pending {...profile} /> : !profile.value.data.available ? <Panel title="Go online to find nearby tasks"><Text style={s.copy}>Turn on your availability above to discover delivery opportunities near you.</Text></Panel> : !started || searching ? <Panel><View accessibilityLiveRegion="polite" style={{ alignItems: 'center', paddingVertical: 6 }}><DiscoveryRadar searching={searching} dark={dark} size={148} centerSize={68} /><Text accessibilityRole="header" style={{ fontFamily: 'Jakarta-Bold', fontSize: 19, textAlign: 'center', color: '#172b20' }}>{searching ? 'Searching nearby' : 'Find delivery tasks near you'}</Text><Text style={[s.copy, { textAlign: 'center', marginTop: 8, marginBottom: 20, lineHeight: 21 }]}>{searching ? 'Looking for available delivery tasks around your location.' : 'Discover available food delivery tasks around your location.'}</Text><Pressable accessibilityRole="button" accessibilityState={{ disabled: searching }} disabled={searching} onPress={() => { setStarted(true); }} style={{ width: '100%', minHeight: 48, borderRadius: 10, backgroundColor: '#087043', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}><Feather name="target" size={18} color="#fff" /><Text style={{ color: '#fff', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>{searching ? 'Searching...' : 'Discover Nearby Tasks'}</Text></Pressable></View></Panel> : !tasks.value ? <Pending {...tasks} /> : <><Text style={s.heading}>Available nearby</Text><Text style={s.copy}>{tasks.value.length} {tasks.value.length === 1 ? 'task' : 'tasks'} found</Text><RefreshResults onPress={tasks.retry} />{!!tasks.error && <Pending {...tasks} />}{tasks.value.length ? tasks.value.map(job => <VolunteerCard key={job.id} job={job} actionTitle="Review and claim" onPress={() => void review(job)} />) : <Panel title="No claimable tasks nearby"><Text style={s.copy}>New tasks appear when nearby food is reserved.</Text></Panel>}</>)}
    <Modal visible={!!focused} transparent animationType="fade" onRequestClose={() => { if (!busy) setFocused(undefined); }}><View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.65)', padding: 20 }}><View style={{ backgroundColor: dark ? '#1C1C1E' : '#fff', borderRadius: 16, padding: 20, gap: 14 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Feather name="package" size={22} color="#15803d" /><Text style={[s.heading, { flex: 1 }]}>Claim delivery</Text><Pressable accessibilityRole="button" accessibilityLabel="Close" disabled={busy} onPress={() => { setFocused(undefined); setError(''); }}><Feather name="x" size={20} color="#52665a" /></Pressable></View><Text style={s.copy}>Confirm your assignment</Text>{focused && <><Text style={s.heading}>{focused.description || human(focused.category)}</Text><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={s.copy}>Quantity</Text><Text style={s.heading}>{foodAmount(focused.quantity, focused.unit)}</Text></View><Text style={s.copy}>Collect before</Text><Text style={s.heading}>{foodDate(focused.useBy)}</Text></>}<View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}><Feather name="map-pin" size={18} color="#15803d" /><View style={{ flex: 1 }}><Text style={s.heading}>Live location required</Text><Text style={s.copy}>Shared with authorized participants during delivery.</Text></View></View><Text style={s.copy}>Pickup and delivery addresses are shared after you accept.</Text>{!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}<View style={{ flexDirection: 'row', gap: 10 }}><Pressable accessibilityRole="button" disabled={busy} onPress={() => { setFocused(undefined); setError(''); }} style={{ flex: 1, minHeight: 48, borderRadius: 10, backgroundColor: '#f4f6f4', alignItems: 'center', justifyContent: 'center' }}><Text style={[s.heading, { color: dark ? '#F5F5F5' : '#152019' }]}>Cancel</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={() => void claim()} style={{ flex: 1, minHeight: 48, borderRadius: 10, backgroundColor: '#087043', alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}><Text style={{ color: '#fff', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>{busy ? 'Claiming...' : 'Claim delivery'}</Text></Pressable></View></View></View></Modal>
  </ScrollView>{taskId && selected && !selected.availability && selected.status === 'AWAITING_CLAIM' && selected.permittedActions.includes('claim') && !current && <FoodDetailActionBar><Action title="Review and claim" disabled={busy} onPress={() => void review(selected)} /></FoodDetailActionBar>}</View>;
}
