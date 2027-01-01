import { DeliveryConfirm } from '@/components/foodguard/DeliveryConfirm';
import { DeliveryTimeline } from '@/components/foodguard/DeliveryTimeline';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme } from '@/constants/native-theme';
import { FoodDetailSummary } from '@/components/foodguard/FoodDetailSummary';
import { foodDate } from '@/lib/food-display';
import { Pressable, ScrollView, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Modal } from 'react-native';
import { useNavigationFullscreen } from '@/components/foodguard/WorkspaceShell';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, usePathname } from 'expo-router';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { NativeApiError, useAuth } from '@/lib/auth';
import { gpsTimestampRetryDelay, isActiveVolunteerDelivery, withLocationDeadline } from '@/lib/live-location';
import { canPreparePickup, createDeliveryMutationGate, deliveryPrimaryAction, refreshCommittedDelivery } from '@/lib/delivery-refresh';
import { useRealtime } from '@/lib/realtime';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { useCompleteVolunteerDelivery, useVolunteerGPS } from '@/lib/volunteer-gps';
import { DeliveryMap, type DeliveryMapStatus } from '@/components/foodguard/DeliveryMap';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { ContactActions } from '@/components/foodguard/ContactActions';
import { Action, Heading, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';

type Delivery = { id: string; status: string; permittedActions: string[]; progressStatus?: string; description?: string; category?: string; photoId?: string | null; foodTags?: string[]; preparedAt?: string; quantity: string; unit: string; useBy: string; pickupAddress?: string; dropoffAddress?: string | null; pickupLat?: number; pickupLng?: number; dropoffLat?: number; dropoffLng?: number; donorName?: string | null; donorContact?: string | null; recipientName?: string | null; recipientContact?: string | null; holdReason?: string | null; assignment?: { code?: string; enabled: boolean; endAt: string | null } | null; monitoringAvailability?: string | null; latestCaptureAt?: string | null; quality?: string | null; risk?: string; progress?: { label: string; steps: { id: string; label: string; state: string; timestamp: string | null }[] } };
type Alert = { id: string; severity: string; status: string; cause: string; createdAt: string };
export default function ActiveDelivery() {
  const monitoring = usePathname() === '/volunteer/monitoring';
  const { request, user, getSessionGeneration, isCurrentSession } = useAuth();
  const socket = useRealtime();
  const gpsMessage = useVolunteerGPS();
  const completeTracking = useCompleteVolunteerDelivery();
  const [confirmation, setConfirmation] = useState<{ action: 'heading'|'pickup'|'transit'|'volunteer-receipt'; title: string }>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(createDeliveryMutationGate());
  const [message, setMessage] = useState('');
  const [arrival, setArrival] = useState<{ phase: string; time: number; demo?: boolean }>();
  const [identity, setIdentity] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [intact, setIntact] = useState(false);
  const [safety, setSafety] = useState(false);
  const [otp, setOtp] = useState('');
  const [deviceCode, setDeviceCode] = useState('');
  const [reason, setReason] = useState('');
  const [reportAction, setReportAction] = useState<'hold' | 'release' | 'manual-resume'>();
  const [navigationMode, setNavigationMode] = useState(false);
  const setShellFullscreen = useNavigationFullscreen();
  useEffect(() => { setShellFullscreen(navigationMode); return () => setShellFullscreen(false); }, [navigationMode, setShellFullscreen]);
  useEffect(() => { if (!navigationMode) return; const subscription = BackHandler.addEventListener('hardwareBackPress', () => { setNavigationMode(false); return true; }); return () => subscription.remove(); }, [navigationMode]);
  const { dark } = useFoodguardAppearance();
  const insets = useSafeAreaInsets();
  const [mapStatus, setMapStatus] = useState<DeliveryMapStatus>({ live: false, denied: false, route: null, arrival: null });
  const mapStatusChanged = useCallback((status: DeliveryMapStatus) => setMapStatus(status), []);
  const commandKey = useRef({ digest: '', key: '' });
  const active = useResource(useCallback(() => request<Page<{ id: string; status: string }>>('/v1/deliveries?view=active&limit=1'), [request]), true, '/v1/deliveries?view=active&limit=1');
  const { retry: retryActive, replace: replaceActive } = active;
  const selected = active.value?.data.find(row => isActiveVolunteerDelivery(row.status))?.id;
  useWorkflowRefresh(() => { if (!active.loading && !selected) retryActive(); });
  const selectedRef = useRef(selected);
  useLayoutEffect(() => { selectedRef.current = selected; }, [selected]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const detail = useResource(useCallback(() => selected ? request<{ data: Delivery }>('/v1/deliveries/' + encodeURIComponent(selected)) : Promise.resolve(undefined), [selected, request]), true);
  const alerts = useResource(useCallback(() => selected ? request<Page<Alert>>('/v1/deliveries/' + encodeURIComponent(selected) + '/alerts') : Promise.resolve(undefined), [selected, request]));
  const record = detail.value && detail.value.data.id === selected ? detail.value.data : undefined;
  const d = record && isActiveVolunteerDelivery(record.status) ? record : undefined;
  useEffect(() => { if (record && !isActiveVolunteerDelivery(record.status)) { completeTracking(record.id, !['AWAITING_CLAIM', 'RELEASED'].includes(record.status)); replaceActive({ data: [], nextCursor: null }); retryActive(); } }, [record, completeTracking, replaceActive, retryActive]);
  const refresh = useRef(detail.retry);
  useEffect(() => { refresh.current = detail.retry; }, [detail.retry]);
  const recordStatus = record?.status;
  useFocusEffect(useCallback(() => {
    if (!selected) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') retryActive(); }, 30000);
    return () => clearInterval(timer);
  }, [selected, retryActive]));
  useEffect(() => {
    if (!selected || !socket || (recordStatus && !isActiveVolunteerDelivery(recordStatus))) return;
    const update = (event: { deliveryId?: string }) => { if (event.deliveryId === selected) { refresh.current(); retryActive(); } };
    const join = () => { socket.emit('join-delivery', selected); refresh.current(); };
    socket.on('delivery-updated', update); socket.on('device-status', update); socket.on('connect', join);
    if (socket.connected) socket.emit('join-delivery', selected);
    return () => { socket.off('delivery-updated', update); socket.off('device-status', update); socket.off('connect', join); };
  }, [selected, socket, recordStatus, retryActive]);
  const [formDelivery, setFormDelivery] = useState(selected);
  if (formDelivery !== selected) { setFormDelivery(selected); setArrival(undefined); setIdentity(false); setPackaging(false); setIntact(false); setSafety(false); setOtp(''); setConfirmation(undefined); setMessage(''); setReportAction(undefined); setReason(''); setNavigationMode(false); setMapStatus({ live: false, denied: false, route: null, arrival: null }); }
  useEffect(() => { commandKey.current = { digest: '', key: '' }; }, [selected]);
  useEffect(() => { if (!arrival || arrival.demo) return; const timer = setTimeout(() => setArrival(current => current === arrival ? undefined : current), Math.max(0, arrival.time + 15000 - Date.now())); return () => clearTimeout(timer); }, [arrival]);
  const primaryAction = deliveryPrimaryAction(d?.permittedActions ?? [], arrival?.phase);
  const pickup = d?.status === 'ASSIGNED';
  const confirmArrival = async () => {
    if (!d || submitting.current.busy) return;
    if (!submitting.current.acquire()) return; setBusy(true); setMessage(''); setArrival(undefined);
    try {
      const path = '/v1/deliveries/' + encodeURIComponent(d.id);
      if (d.permittedActions.includes('heading')) {
        const digest = 'heading{}';
        if (commandKey.current.digest !== digest) commandKey.current = { digest, key: Crypto.randomUUID() };
        await request(path + '/heading', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': commandKey.current.key }, body: '{}' });
        commandKey.current = { digest: '', key: '' }; detail.retry();
      }
      const initial = await request<{ data: { phase: string; status: string; demoBypass?: boolean } }>(path + '/arrival');
      const expectedPhase = d.status === 'ASSIGNED' ? 'pickup' : 'dropoff';
      if (initial.data.status === 'arrived' && initial.data.phase === expectedPhase) {
        setArrival({ phase: expectedPhase, time: Date.now() }); setMessage(expectedPhase === 'pickup' ? 'Arrived at pickup.' : 'Arrived at drop-off.'); return;
      }
      if (initial.data.demoBypass && initial.data.status === 'confirm' && initial.data.phase === expectedPhase) {
        setArrival({ phase: expectedPhase, time: Date.now(), demo: true }); setMessage('Demo arrival confirmed.'); return;
      }
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error('Allow location access to confirm arrival.');
      const position = await withLocationDeadline(() => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
      const accuracy = position.coords.accuracy;
      if (accuracy == null || accuracy > 20 || Date.now() - position.timestamp > 15000) throw new Error('A fresh GPS fix accurate within 20 metres is required.');
      const locationBody = JSON.stringify({ lat: position.coords.latitude, lng: position.coords.longitude, accuracyM: accuracy, capturedAt: new Date(position.timestamp).toISOString(), consent: true });
      const post = () => request(path + '/location', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: locationBody });
      try { await post(); } catch (e) {
        if (e instanceof NativeApiError && e.status === 409) {
          // The foreground watcher may already have committed a newer fix.
          // Reconcile arrival from the server before considering a timestamp retry.
          const current = await request<{ data: { phase: string; status: string } }>(path + '/arrival');
          if (current.data.status === 'arrived' && current.data.phase === expectedPhase) {
            setArrival({ phase: expectedPhase, time: Date.now() }); setMessage(expectedPhase === 'pickup' ? 'Arrived at pickup.' : 'Arrived at drop-off.'); return;
          }
        }
        const delay = e instanceof NativeApiError && e.status === 409 && e.message === 'Location timestamp is outside custody or already recorded.' ? gpsTimestampRetryDelay(position.timestamp, e.serverDate, Date.now()) : null;
        if (delay == null) throw e;
        await new Promise(resolve => setTimeout(resolve, delay));
        if (Date.now() - position.timestamp > 15000) throw new Error('A fresh GPS fix accurate within 20 metres is required.');
        await post();
      }
      const result = await request<{ data: { phase: string; status: string } }>(path + '/arrival');
      const phase = d.status === 'ASSIGNED' ? 'pickup' : 'dropoff';
      if (result.data.phase !== phase || result.data.status !== 'arrived') throw new Error('Arrival could not be confirmed. Check your location and try again.');
      setArrival({ phase, time: Date.now() }); setMessage(phase === 'pickup' ? 'Arrived at pickup.' : 'Arrived at drop-off.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not confirm arrival.'); detail.retry(); }
    finally { submitting.current.release(); setBusy(false); }
  };
  const execute = async (action: 'heading' | 'pickup' | 'transit' | 'volunteer-receipt', now: number) => {
    if (!d || submitting.current.busy || !d.permittedActions?.includes(action)) return;
    const phase = action === 'pickup' ? 'pickup' : 'dropoff';
    if ((action === 'pickup' || action === 'volunteer-receipt') && (!arrival || arrival.phase !== phase || (!arrival.demo && now - arrival.time > 15000))) { setArrival(undefined); setMessage('Confirm arrival again with a fresh GPS fix.'); return; }
    if (action === 'pickup' && !(identity && packaging && intact && safety)) return;
    if (action === 'volunteer-receipt' && !/^\d{6}$/.test(otp)) return;
    const body = action === 'pickup' ? { checklist: { identityChecked: true, packagingInspected: true }, packagingCondition: 'INTACT', manualSafetyConfirmed: true, ...(arrival?.demo ? { arrivalConfirmed: true } : {}) } : action === 'volunteer-receipt' ? { otp, ...(arrival?.demo ? { arrivalConfirmed: true } : {}) } : {};
    const digest = action + JSON.stringify(body);
    if (commandKey.current.digest !== digest) commandKey.current = { digest, key: Crypto.randomUUID() };
    const owner = user?.id, generation = getSessionGeneration();
    if (!submitting.current.acquire()) return; setBusy(true); setMessage('');
    try { const result = await request<{ data: { id: string; status: string } }>('/v1/deliveries/' + encodeURIComponent(d.id) + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': commandKey.current.key }, body: JSON.stringify(body) });
      if (result.data.id !== d.id) throw new Error('Unexpected delivery response.');
      if (action === 'volunteer-receipt') {
        if (result.data.status !== 'DELIVERED') throw new Error('Delivery was not confirmed. Check the latest delivery status before trying again.');
        if (!mounted.current || selectedRef.current !== d.id || !owner || !isCurrentSession(owner, generation)) return;
        completeTracking(d.id); replaceActive({ data: [], nextCursor: null }); setOtp(''); setArrival(undefined); setMessage(''); commandKey.current = { digest: '', key: '' }; retryActive(); return;
      }
      commandKey.current = { digest: '', key: '' }; setArrival(undefined); setMessage('Delivery updated.'); alerts.retry();
      if (action === 'pickup' && result.data.status === 'PICKED_UP' && mounted.current && selectedRef.current === d.id && !!owner && isCurrentSession(owner, generation)) {
        try {
          const latest = await request<{ data: Delivery }>('/v1/deliveries/' + encodeURIComponent(d.id));
          if (latest.data.id === d.id && latest.data.status === 'PICKED_UP' && latest.data.permittedActions.includes('transit') && mounted.current && selectedRef.current === d.id && isCurrentSession(owner, generation)) {
            const digest = 'transit{}'; if (commandKey.current.digest !== digest) commandKey.current = { digest, key: Crypto.randomUUID() };
            await request('/v1/deliveries/' + encodeURIComponent(d.id) + '/transit', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': commandKey.current.key }, body: '{}' });
            commandKey.current = { digest: '', key: '' };
          }
        } catch { setMessage('Pickup confirmed. Start transit to continue.'); }
      }
      try { await refreshCommittedDelivery(d.id, () => request<{ data: Delivery }>('/v1/deliveries/' + encodeURIComponent(d.id)), () => mounted.current && selectedRef.current === d.id && !!owner && isCurrentSession(owner, generation), detail.replace); }
      catch { detail.retry(); }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Delivery update failed.');
      try {
        await refreshCommittedDelivery(d.id, () => request<{ data: Delivery }>('/v1/deliveries/' + encodeURIComponent(d.id)), () => mounted.current && selectedRef.current === d.id && !!owner && isCurrentSession(owner, generation), detail.replace);
      } catch { detail.retry(); }
    }
    finally { submitting.current.release(); setBusy(false); }
  };
  const confirm = (action: 'heading' | 'pickup' | 'transit' | 'volunteer-receipt', title: string) => setConfirmation({ action, title });
  const updateDevice = async (remove: boolean) => {
    if (!d || submitting.current.busy || d.status !== 'ASSIGNED' || !d.permittedActions.includes('pickup')) return;
    if (!remove && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(deviceCode.trim())) { setMessage('Enter a valid device code.'); return; }
    if (!submitting.current.acquire()) return; setBusy(true); setMessage('');
    try { await request('/v1/deliveries/' + encodeURIComponent(d.id) + '/device-assignment', remove ? { method: 'DELETE' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: deviceCode.trim() }) }); setDeviceCode(''); setMessage(remove ? 'Device unpaired.' : 'Device paired.'); detail.retry(); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Device update failed.'); detail.retry(); }
    finally { submitting.current.release(); setBusy(false); }
  };
  const report = async (action: 'hold' | 'release' | 'manual-resume') => {
    if (!d || submitting.current.busy || !d.permittedActions.includes(action) || !reason.trim() || (action === 'manual-resume' && !safety)) return;
    const body = action === 'manual-resume' ? { inspection: reason.trim(), manualSafetyConfirmed: true } : { reason: reason.trim() };
    const digest = action + JSON.stringify(body);
    if (commandKey.current.digest !== digest) commandKey.current = { digest, key: Crypto.randomUUID() };
    if (!submitting.current.acquire()) return; setBusy(true); setMessage('');
    try { await request('/v1/deliveries/' + encodeURIComponent(d.id) + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': commandKey.current.key }, body: JSON.stringify(body) }); commandKey.current = { digest: '', key: '' }; setReportAction(undefined); setReason(''); setMessage('Delivery updated.'); if (action === 'release') { completeTracking(d.id, false); replaceActive({ data: [], nextCursor: null }); retryActive(); } else { detail.retry(); alerts.retry(); } }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Delivery update failed.'); detail.retry(); }
    finally { submitting.current.release(); setBusy(false); }
  };
  return <View style={{ flex: 1 }}><ScrollView screenBackground={!navigationMode} scrollEnabled={!navigationMode} keyboardShouldPersistTaps="handled" contentContainerStyle={navigationMode ? { flexGrow: 1 } : s.page}>{monitoring && <Heading title="Device monitoring" subtitle={d?.progress?.label ?? (d ? human(d.status) : '')} />}{monitoring && <Text style={s.copy}>{gpsMessage}</Text>}
    {!selected ? active.value ? <DeliveryCard title="No active delivery"><Text style={s.copy}>Find an available delivery when you are ready.</Text><Action primary title="Find deliveries" onPress={() => router.replace('/volunteer/tasks')} /><Action title="Delivery history" onPress={() => router.push('/volunteer/history')} /></DeliveryCard> : <DeliveryLoading {...active} /> : !d ? record ? <DeliveryCard title="No active delivery"><Action primary title="Find deliveries" onPress={() => router.replace('/volunteer/tasks')} /></DeliveryCard> : <DeliveryLoading {...detail} /> : <>
      <View style={navigationMode ? { flex: 1 } : undefined}><DeliveryMap key={d.id} hideTitle compact fill={navigationMode} sharingStatus={gpsMessage} bottomInset={210} onExit={() => setNavigationMode(false)} onStatus={mapStatusChanged} path={'/v1/deliveries/' + encodeURIComponent(d.id)} delivery={d} /></View>
      <View style={navigationMode ? { padding: 14, paddingBottom: 14 + insets.bottom, gap: 8, backgroundColor: dark ? '#202329' : '#fff' } : { gap: 8 }}>
        <Text style={s.heading}>{d.progress?.label ?? human(d.status)}</Text>
        <Text style={s.copy}>{mapStatus.arrival && mapStatus.remainingSeconds != null ? `${Math.ceil(mapStatus.remainingSeconds / 60)} min ? ${mapStatus.remainingM != null ? (mapStatus.remainingM < 1000 ? Math.round(mapStatus.remainingM) + ' m' : (mapStatus.remainingM / 1000).toFixed(1) + ' km') : 'Distance unavailable'} ? Arrives ${new Date(mapStatus.arrival).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'ETA and route unavailable'}</Text>
        <Text numberOfLines={2} style={s.copy}>{pickup ? d.pickupAddress || 'Pickup address unavailable' : d.dropoffAddress || 'Destination address unavailable'}</Text>
        {navigationMode ? <>{!!message && <Text accessibilityRole="alert" style={s.copy}>{message}</Text>}{primaryAction && <Action primary title={primaryAction === 'destination-arrival' || primaryAction === 'pickup-arrival' ? 'Confirm arrival' : primaryAction === 'pickup' ? 'Complete pickup checklist' : primaryAction === 'receipt' ? 'Verify delivery OTP' : 'Start transit'} disabled={busy} onPress={() => { if (primaryAction === 'destination-arrival' || primaryAction === 'pickup-arrival') void confirmArrival(); else setNavigationMode(false); }} />}</> : !monitoring && <Action primary title="Navigate" onPress={() => setNavigationMode(true)} />}
      </View>
      <View style={navigationMode ? { display: 'none' } : { gap: 12 }}><DeliveryTimeline delivery={d} />
      <DeliveryCard><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: '#eaf5ed', alignItems: 'center', justifyContent: 'center' }}><Feather name="check" size={20} color="#15803d" /></View><View><Text style={s.heading}>Delivery actions</Text>{(!d.assignment || d.monitoringAvailability) && <Text style={s.copy}>Manual food safety verification</Text>}</View></View>{!!message && <Text accessibilityRole="alert" style={s.copy}>{message}</Text>}{!!detail.error && <Text accessibilityRole="alert" style={s.copy}>{detail.error}</Text>}<Action title="Refresh delivery" disabled={busy || detail.loading || active.loading} onPress={() => { detail.retry(); retryActive(); alerts.retry(); }} />{canPreparePickup(d.permittedActions ?? []) && <><Text style={s.copy}>Pickup safety checklist</Text>{([[identity, setIdentity, 'I verified the donor and food'], [packaging, setPackaging, 'I inspected the packaging'], [intact, setIntact, 'The packaging is intact'], [safety, setSafety, 'I manually checked the food, storage conditions and packaging for safety before pickup']] as const).map(([checked, setter, label]) => <Pressable key={label} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => setter(!checked)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, backgroundColor: '#f4f6f4' }}><View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 1, borderColor: '#a6b2aa', alignItems: 'center', justifyContent: 'center', backgroundColor: checked ? '#15803d' : 'transparent' }}>{checked && <Feather name="check" size={14} color="#fff" />}</View><Text style={[s.copy, { flex: 1, color: '#172b20' }]}>{label}</Text></Pressable>)}{primaryAction === 'pickup-arrival' ? <Action primary title={busy ? 'Confirming arrival...' : 'Confirm arrival at pickup'} disabled={busy} onPress={() => void confirmArrival()} /> : primaryAction === 'pickup' && <Action primary title="Confirm pickup" disabled={busy || !(identity && packaging && intact && safety)} onPress={() => confirm('pickup', 'Confirm pickup')} />}</>}
      {primaryAction === 'transit' && <Action title="Start transit" disabled={busy} onPress={() => confirm('transit', 'Start transit')} />}
      {primaryAction === 'destination-arrival' && <Action primary title={busy ? 'Confirming arrival...' : 'Confirm arrival at destination'} disabled={busy} onPress={() => void confirmArrival()} />}
      {primaryAction === 'receipt' && <><Text style={s.copy}>Ask the assigned orphanage for their six-digit delivery OTP after handover.</Text><TextInput style={s.input} value={otp} onChangeText={setOtp} keyboardType="number-pad" maxLength={6} accessibilityLabel="Delivery OTP" /><Action primary title={busy ? 'Verifying...' : 'Verify OTP & Deliver'} disabled={busy || !/^\d{6}$/.test(otp)} onPress={() => confirm('volunteer-receipt', 'Delivery confirmation')} /></>}
      {d.permittedActions?.some(action => ['hold', 'release', 'manual-resume'].includes(action)) && <>{(['hold', 'release', 'manual-resume'] as const).filter(action => d.permittedActions.includes(action)).map(action => <Pressable key={action} accessibilityRole="button" disabled={busy} onPress={() => { setReason(''); if (action === 'manual-resume') setSafety(false); setReportAction(action); }} style={{ minHeight: 40, alignItems: 'flex-start', justifyContent: 'center' }}><Text style={{ color: '#172b20', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>{action === 'hold' ? 'Report a concern' : action === 'release' ? 'Release assignment' : 'Resume after manual inspection'}</Text></Pressable>)}</>}
      <Modal visible={!!reportAction} transparent animationType="fade" onRequestClose={() => { if (!busy) { setReportAction(undefined); setReason(''); } }}><View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0, 0, 0, 0.65)' }}><DeliveryCard modal icon="shield" title={reportAction === 'release' ? 'Release assignment' : reportAction === 'hold' ? 'Report a concern' : 'Resume after manual inspection'}><Text style={s.copy}>{reportAction === 'manual-resume' ? 'Describe the food, storage conditions and packaging inspection before resuming.' : reportAction === 'release' ? 'Release this assignment so another volunteer can accept it. A reason is required.' : 'Describe the food safety concern. Transport will pause for review.'}</Text><TextInput style={s.input} value={reason} onChangeText={setReason} placeholder="Reason or inspection" accessibilityLabel="Reason or inspection" maxLength={500} multiline />{reportAction === 'manual-resume' && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: safety }} onPress={() => setSafety(!safety)}><Text style={s.copy}>{safety ? '[x]' : '[ ]'} I inspected the food, storage conditions and packaging and confirm they are safe to continue.</Text></Pressable>}<Action title="Confirm" disabled={busy || !reason.trim() || (reportAction === 'manual-resume' && !safety)} onPress={() => { if (reportAction) void report(reportAction); }} /><Pressable accessibilityRole="button" disabled={busy} onPress={() => { setReportAction(undefined); setReason(''); }} style={{minHeight:44,alignItems:'center',justifyContent:'center'}}><Text style={s.heading}>Cancel</Text></Pressable></DeliveryCard></View></Modal>
      </DeliveryCard>
      <FoodDetailSummary food={d} showSafety />
      <DeliveryCard title="Pickup and drop-off">{([{ title: 'PICKUP', name: d.donorName || 'Donor', address: d.pickupAddress, phone: d.donorContact }, { title: 'DROP-OFF', name: d.recipientName || 'Orphanage', address: d.dropoffAddress, phone: d.recipientContact }] as const).map(stop => <View key={stop.title} style={{ flexDirection: 'row', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#dfe7df' }}><Feather name="map-pin" size={18} color="#15803d" /><View style={{ flex: 1, gap: 5 }}><Text style={[s.copy, { fontSize: 10, fontFamily: 'Inter-SemiBold' }]}>{stop.title}</Text><Text style={s.heading}>{stop.name}</Text><Text style={s.copy}>{stop.address || 'Address unavailable'}</Text><ContactActions compact name={stop.name} phone={stop.phone} /></View></View>)}</DeliveryCard>

      {d.status === 'ASSIGNED' && d.permittedActions?.includes('pickup') && <DeliveryCard title="IoT device (Optional)">{d.assignment ? <Action title="Unpair device" disabled={busy} onPress={() => void updateDevice(true)} /> : <><TextInput style={s.input} value={deviceCode} onChangeText={setDeviceCode} placeholder="Device code" accessibilityLabel="Device code" maxLength={80} /><Action title={busy ? 'Pairing…' : 'Pair device'} disabled={busy || !deviceCode.trim()} onPress={() => void updateDevice(false)} /></>}</DeliveryCard>}
      {monitoring && <DeliveryCard title="IoT monitoring"><Text style={s.copy}>{d.assignment ? `${d.assignment.code || 'Assigned device'} · ${d.assignment.enabled ? 'Enabled' : 'Disabled'}${d.assignment.endAt ? ' · Assignment ended' : ''}` : 'No device paired · Manual verification'}</Text>{d.monitoringAvailability && <Text style={s.copy}>{human(d.monitoringAvailability)}</Text>}{d.latestCaptureAt && <Text style={s.copy}>Last reading: {foodDate(d.latestCaptureAt)}</Text>}{d.quality && <Text style={s.copy}>Quality: {human(d.quality)}</Text>}{d.risk && <Text style={s.copy}>Risk: {human(d.risk)}</Text>}</DeliveryCard>}
      {(monitoring || !!alerts.error || !!alerts.value?.data.length) && <DeliveryCard title="Delivery alerts">{!alerts.value ? <Pending {...alerts} /> : alerts.value.data.length ? alerts.value.data.map(alert => <Text key={alert.id} style={s.copy}>{human(alert.severity)} · {human(alert.status)} · {human(alert.cause)} · {foodDate(alert.createdAt)}</Text>) : <Text style={s.copy}>No active alerts.</Text>}</DeliveryCard>}
      </View>
    </>}
    {confirmation && <DeliveryConfirm title={confirmation.title} icon={confirmation.action === 'volunteer-receipt' ? 'shield' : confirmation.action === 'pickup' ? 'package' : 'navigation'} message={confirmation.action === 'volunteer-receipt' ? 'Verify the recipient OTP and complete this delivery. GPS sharing will stop after confirmation.' : confirmation.action === 'pickup' ? 'Confirm that you inspected the food and packaging. This starts food custody and transport to the recipient.' : 'Confirm you are transporting the inspected food to the recipient.'} onCancel={() => setConfirmation(undefined)} onConfirm={() => { const action = confirmation.action; setConfirmation(undefined); void execute(action, Date.now()); }} />}
  </ScrollView></View>;
}

function DeliveryCard({title,children,modal=false,icon}:{title?:string;children?:React.ReactNode;modal?:boolean;icon?:'shield'}) {
 const {dark}=useFoodguardAppearance();
 return <View style={{padding:modal?20:12,gap:modal?14:10,borderRadius:modal?24:12,backgroundColor:dark?'#1C1C1E':lightTheme.card}}>{title&&<View style={{flexDirection:'row',alignItems:'center',gap:10}}>{icon&&<Feather name={icon} size={24} color={dark?'#82B394':lightTheme.primary}/>}<Text style={[s.heading,{flexShrink:1,color:dark?darkTheme.text:lightTheme.text}]}>{title}</Text></View>}{children}</View>;
}

function DeliveryLoading({ error, retry }: { error: string; retry: () => void }) {
  const { dark } = useFoodguardAppearance();
  if (error) return <DeliveryCard title="Delivery unavailable"><Text accessibilityRole="alert" style={s.copy}>{error}</Text><Action title="Retry" onPress={retry} /></DeliveryCard>;
  return <View accessibilityLabel="Loading delivery" style={{ gap: 12 }}>{[180, 60, 100].map(height => <View key={height} style={{ height, borderRadius: 12, backgroundColor: dark ? '#202329' : '#e8eee9' }} />)}</View>;
}
