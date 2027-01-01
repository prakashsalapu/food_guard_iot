import { foodDate } from '@/lib/food-display';
import { Pressable, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { Image, Modal } from 'react-native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Action, PageBody, Panel, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';
import { FoodDetailSummary } from '@/components/foodguard/FoodDetailSummary';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { canManageDevice, validDeviceCode } from '@/lib/monitoring-display';

type Delivery = { id: string; status: string; description?: string; category?: string; quantity: string; unit: string; useBy: string; preparedAt?: string; photoId?: string | null; foodTags?: string[]; pickupAddress?: string; permittedActions: string[]; assignment?: { code?: string; enabled: boolean; startAt?: string; endAt: string | null } | null; monitoringAvailability?: string | null; latestCaptureAt?: string | null; quality?: string | null; risk?: string };
type Alert = { id: string; severity: string; status: string; cause: string; createdAt: string };

function FoodDetails({ delivery }: { delivery: Delivery }) {
  const { request } = useAuth();
  const [preview, setPreview] = useState(false);
  const photo = useResource(useCallback(() => delivery.photoId ? request<string>('/v1/photos/' + encodeURIComponent(delivery.photoId) + '?width=256') : Promise.resolve(undefined), [request, delivery.photoId]));
  return <View style={{ gap: 10 }}>
    <FoodDetailSummary food={delivery} showSafety />
    {delivery.photoId && photo.value && <Pressable accessibilityRole="button" onPress={() => setPreview(true)}><Text style={s.copy}>View full image</Text></Pressable>}
    <Modal visible={preview} transparent animationType="fade" onRequestClose={() => setPreview(false)}><View style={{ flex: 1, padding: 20, backgroundColor: 'rgba(0, 0, 0, 0.65)', justifyContent: 'center' }}><Panel modal title="Food image">{photo.value && <Image source={{ uri: photo.value }} accessibilityLabel="Food photo" resizeMode="contain" style={{ width: '100%', height: 320 }} />}<Action title="Close" onPress={() => setPreview(false)} /></Panel></View></Modal>
  </View>;
}

export default function Monitoring() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { request, user, getSessionGeneration, isCurrentSession } = useAuth();
  const socket = useRealtime();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [alertError, setAlertError] = useState('');
  const [pagination, setPagination] = useState<{ deliveryId?: string; alerts: Alert[]; cursor: string | null }>({ alerts: [], cursor: null });
  const active = useResource(useCallback(() => id ? Promise.resolve(undefined) : request<Page<{ id: string }>>('/v1/deliveries?view=active&limit=1'), [id, request]));
  const selected = id ?? active.value?.data[0]?.id;
  const selectedRef = useRef(selected);
  useLayoutEffect(() => { selectedRef.current = selected; }, [selected]);
  const detail = useResource(useCallback(() => selected ? request<{ data: Delivery }>('/v1/deliveries/' + encodeURIComponent(selected)) : Promise.resolve(undefined), [selected, request]), true);
  const alerts = useResource(useCallback(async () => selected ? { id: selected, page: await request<Page<Alert>>('/v1/deliveries/' + encodeURIComponent(selected) + '/alerts') } : undefined, [selected, request]));
  const alertPage = alerts.value?.id === selected ? alerts.value?.page : undefined;
  const delivery = detail.value && detail.value.data.id === selected ? detail.value.data : undefined;
  const retry = useRef(detail.retry);
  useEffect(() => { retry.current = detail.retry; }, [detail.retry]);
  useEffect(() => {
    if (!selected || !socket) return;
    const update = (event: { deliveryId?: string }) => { if (event.deliveryId === selected) retry.current(); };
    const join = () => { socket.emit('join-delivery', selected); retry.current(); };
    socket.on('delivery-updated', update); socket.on('device-status', update); socket.on('connect', join);
    if (socket.connected) socket.emit('join-delivery', selected);
    return () => { socket.off('delivery-updated', update); socket.off('device-status', update); socket.off('connect', join); };
  }, [selected, socket]);
  useWorkflowRefresh(() => { if (!id) active.retry(); if (selected) { detail.retry(); alerts.retry(); setPagination({ alerts: [], cursor: null }); } });
  const canPair = canManageDevice(delivery);
  const updateDevice = async (remove: boolean) => {
    if (!delivery || busy || !canPair) return;
    if (!remove && !validDeviceCode(code)) { setMessage('Enter a valid device code.'); return; }
    const owner = user?.id, generation = getSessionGeneration();
    if (!owner || !isCurrentSession(owner, generation)) return;
    setBusy(true); setMessage('');
    try { await request('/v1/deliveries/' + encodeURIComponent(delivery.id) + '/device-assignment', remove ? { method: 'DELETE' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.trim() }) }); if (isCurrentSession(owner, generation) && selectedRef.current === delivery.id) { setCode(''); setMessage(remove ? 'Device unpaired.' : 'Device paired.'); detail.retry(); } }
    catch (error) { if (isCurrentSession(owner, generation) && selectedRef.current === delivery.id) { setMessage(error instanceof Error ? error.message : 'Device update failed.'); detail.retry(); } }
    finally { setBusy(false); }
  };
  const moreAlerts = async () => {
    const next = pagination.deliveryId === selected ? pagination.cursor : alertPage?.nextCursor;
    if (!selected || !next || busy) return;
    const owner = user?.id, generation = getSessionGeneration();
    if (!owner || !isCurrentSession(owner, generation)) return;
    setBusy(true); setAlertError('');
    try { const page = await request<Page<Alert>>('/v1/deliveries/' + encodeURIComponent(selected) + '/alerts?cursor=' + encodeURIComponent(next)); if (isCurrentSession(owner, generation) && selectedRef.current === selected) setPagination(previous => ({ deliveryId: selected, alerts: [...(previous.deliveryId === selected ? previous.alerts : []), ...page.data], cursor: page.nextCursor })); }
    catch (error) { if (isCurrentSession(owner, generation) && selectedRef.current === selected) setAlertError(error instanceof Error ? error.message : 'Could not load alerts.'); }
    finally { setBusy(false); }
  };
  const allAlerts = [...(alertPage?.data ?? []), ...(pagination.deliveryId === selected ? pagination.alerts : [])];
  const nextCursor = pagination.deliveryId === selected ? pagination.cursor : alertPage?.nextCursor;
  return <PageBody><Text accessibilityRole="header" style={{ color: '#172b20', fontFamily: 'Jakarta-Bold', fontSize: 20, lineHeight: 25, letterSpacing: -0.7 }}>Device monitoring</Text>
    {!selected ? !id && active.value ? <Panel title="No active delivery"><Action title="Browse available tasks" onPress={() => router.push('/volunteer/tasks')} /></Panel> : <Pending {...active} /> : !delivery ? <Pending {...detail} /> : <>
      <FoodDetails key={delivery.id} delivery={delivery} />
      {(!delivery.assignment || delivery.monitoringAvailability) && <Panel><Text style={[s.copy, { color: "#172b20", fontSize: 16 }]}>Manual verification</Text></Panel>}
      <Panel title="IoT device (Optional)">{delivery.assignment ? <><Text style={s.copy}>Device code · {delivery.assignment.code || 'Unavailable'}</Text><Text style={s.copy}>Assignment · {delivery.assignment.endAt ? 'Ended' : 'Paired'}</Text>{delivery.assignment.startAt && <Text style={s.copy}>Assignment start · {foodDate(delivery.assignment.startAt)}</Text>}<Text style={s.copy}>Device availability · {delivery.assignment.enabled ? 'Enabled' : 'Disabled'}</Text><Text style={s.copy}>Connectivity · Unavailable</Text>{canPair && <Action title="Unpair device" disabled={busy} onPress={() => void updateDevice(true)} />}</> : <><Text style={[s.copy, { color: "#172b20", fontSize: 16 }]}>No device is paired.</Text>{canPair && <><Text style={[s.copy, { color: "#172b20", fontSize: 16 }]}>Device code</Text><TextInput style={[s.input, { width: "75%", maxWidth: 260 }]} value={code} onChangeText={setCode} accessibilityLabel="Device code" maxLength={80} autoCapitalize="none" /><Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !code.trim() }} disabled={busy || !code.trim()} onPress={() => void updateDevice(false)} style={{ alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 15, borderRadius: 10, backgroundColor: "#087043", justifyContent: "center", opacity: busy || !code.trim() ? 0.55 : 1 }}><Text style={s.btnText}>{busy ? "Pairing..." : "Pair device"}</Text></Pressable></>}</>}{!!message && <Text accessibilityRole="alert" style={s.copy}>{message}</Text>}</Panel>
      {!delivery.assignment ? <Panel><Text style={[s.copy, { color: "#172b20", fontSize: 16 }]}>Manual verification</Text></Panel> : <Panel title="Monitoring status"><Text style={s.copy}>Last captured reading · {delivery.latestCaptureAt ? foodDate(delivery.latestCaptureAt) : 'Unavailable'}</Text><Text style={s.copy}>Monitoring quality · {delivery.quality ? human(delivery.quality) : 'Unavailable'}</Text><Text style={s.copy}>Risk status · {delivery.risk === 'HOLD' ? 'On hold — review required' : delivery.risk === 'WARNING' ? 'Warning — inspect conditions' : delivery.risk === 'MONITORING' ? 'Monitoring — no configured anomaly detected' : 'Reading unavailable'}</Text></Panel>}
      <Panel title="Delivery alerts">{!alertPage ? <Pending {...alerts} /> : allAlerts.length ? allAlerts.map(alert => <View key={alert.id} style={{ borderBottomWidth: 1, borderColor: '#dfe7df', paddingVertical: 8 }}><Text style={s.heading}>{human(alert.severity)} · {human(alert.status)}</Text><Text style={s.copy}>{human(alert.cause)} · {foodDate(alert.createdAt)}</Text></View>) : <Text style={s.copy}>No alerts recorded.</Text>}{!!alertError && <Text accessibilityRole="alert" style={s.error}>{alertError}</Text>}{nextCursor && <Action title={busy ? 'Loading...' : 'Load more'} disabled={busy} onPress={() => void moreAlerts()} />}</Panel>
    </>}
  </PageBody>;
}
