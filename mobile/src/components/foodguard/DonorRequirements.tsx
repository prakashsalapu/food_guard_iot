import { foodAmount, foodDate } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useFoodguardAppearance } from '@/lib/appearance';
import { useCallback, useEffect, useState } from 'react';
import { DiscoveryRadar } from '@/components/foodguard/DiscoveryRadar';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { discoverRequirements, type Requirement } from '@/lib/donor-requirements';
import { Action, PageBody, Panel, Pending, human, s, useResource } from './DonorUI';

export function DonorRequirements({ enabled = true, onShowAllocations }: { enabled?: boolean; onShowAllocations?: () => void }) {
  const { requirement } = useLocalSearchParams<{ requirement?: string }>();
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [started, setStarted] = useState(false);
  const [selected, setSelected] = useState<string | undefined>(requirement);
  const rows = useResource(useCallback(async () => {
    if (!started || !enabled) return undefined;
    return discoverRequirements(request);
  }, [request, started, enabled]), true, started && enabled ? "/v1/food-requirements?status=PENDING&sort=priority" : undefined);
  const detail = useResource(useCallback(() => selected && enabled ? request<{ data: Requirement[] }>('/v1/food-requirements?id=' + encodeURIComponent(selected)) : Promise.resolve(undefined), [request, selected, enabled]));
  const row = selected ? detail.value?.data.find(value => value.id === selected) : undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const deadlines = (rows.value ?? []).map(item => Date.parse(item.requiredBy)).filter(value => Number.isFinite(value) && value > now); if (!deadlines.length) return; const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(Math.min(...deadlines) - Date.now(), 2147483647))); return () => clearTimeout(timer); }, [rows.value, now]);
  useWorkflowRefresh(() => { if (started && enabled) rows.retry(); if (selected && enabled) detail.retry(); });
  const searching = started && enabled && (!rows.value && !rows.error);
  return <PageBody><View style={{ gap: 8 }}><View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}><Feather name="map-pin" size={16} color="#15803d" /><Text style={{ ...s.copy, flex: 1 }}>Discover food requirements within 5 km of your location.</Text></View></View>
    {selected && enabled && <Panel title="Request details">{!detail.value ? <Pending {...detail} /> : !row ? <Text style={s.copy}>This request is unavailable in the current results.</Text> : <><Text style={s.heading}>{human(row.category)} · {foodAmount(row.quantity, row.unit)}</Text><Text style={s.copy}>{row.orphanageName || 'Orphanage'} · {human(row.status)}</Text><Text style={s.copy}>Required by: {foodDate(row.requiredBy)}</Text>{!!row.description && <Text style={s.copy}>{row.description}</Text>}<Text style={s.copy}>Delivery location: {row.address || (row.distanceM != null ? (row.distanceM / 1000).toFixed(1) + ' km away. Address shared after fulfilment.' : 'Address shared after fulfilment.')}</Text>{row.reservationId && row.isMine && <ReservationLinks id={row.reservationId} />}</>}<Action title="Close" onPress={() => setSelected(undefined)} /></Panel>}
    {(!started || searching) ? <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 430, paddingTop: 35, paddingBottom: 20 }}><DiscoveryRadar searching={searching} dark={dark} /><Text accessibilityRole="header" style={{ fontFamily: 'Jakarta-Bold', fontSize: 20, letterSpacing: -0.5, textAlign: 'center', color: '#172b20' }}>{searching ? 'Searching nearby' : 'Find food requests near you'}</Text><Text style={{ ...s.copy, maxWidth: 360, marginTop: 10, marginBottom: 22, textAlign: 'center', lineHeight: 23 }}>{searching ? 'Looking for food requests around your location.' : 'Discover nearby organizations that need food and help fulfil their requirements.'}</Text><Pressable accessibilityRole="button" accessibilityState={{ disabled: searching }} disabled={searching} onPress={() => { setStarted(true); }} style={{ width: '100%', maxWidth: 340, minHeight: 50, borderRadius: 11, backgroundColor: '#087043', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }}><Feather name="target" size={18} color="#fff" /><Text style={{ color: '#fff', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>{searching ? 'Searching...' : 'Discover Nearby Requests'}</Text></Pressable></View> : !enabled ? <Panel title="Nearby requests unavailable"><Text style={s.copy}>Nearby food requests are not enabled for this connection.</Text>{onShowAllocations && <Action title="View allocation requests" onPress={onShowAllocations} />}</Panel> : !rows.value ? <Pending {...rows} /> : <><Text style={s.heading}>Requests nearby</Text><Text style={s.copy}>{rows.value.length} {rows.value.length === 1 ? 'request' : 'requests'} found</Text>{rows.loading && <DiscoveryRadar searching dark={dark} size={36} centerSize={25} />}<Action title="Refresh Results" disabled={rows.loading} onPress={rows.retry} />{!!rows.error && <Pending {...rows} />}{rows.value.length ? rows.value.map(item => <Panel key={item.id} title={item.orphanageName || 'Orphanage'}><Text style={s.copy}>{item.distanceM == null ? 'Distance unavailable' : (item.distanceM / 1000).toFixed(1) + ' km away'} · {item.urgent ? 'Urgent' : 'Normal'}</Text><Text style={s.heading}>Food required: {human(item.category)}</Text><Text style={s.copy}>Quantity: {foodAmount(item.quantity, item.unit)}</Text><Text style={s.copy}>Required by: {foodDate(item.requiredBy)}</Text><Text style={s.copy}>Status: {human(item.status)}</Text>{!!item.description && <Text style={s.copy}>{item.description}</Text>}<Action title="View details" onPress={() => setSelected(item.id)} />{item.status === 'PENDING' && Date.parse(item.requiredBy) > now && <Action title="Fulfil request" onPress={() => router.push({ pathname: '/donor/create', params: { requirement: item.id } })} />}</Panel>) : <Panel title="No food requests nearby"><Text style={s.copy}>There are no available food requests within 5 km right now. Please check again later.</Text></Panel>}</>}
  </PageBody>;
}

function ReservationLinks({ id }: { id: string }) {
  const { request } = useAuth();
  const result = useResource(useCallback(() => request<{ data: { donationId: string; deliveryId: string; status: string; deliveryStatus: string } }>('/v1/requests/' + encodeURIComponent(id)), [request, id]));
  if (!result.value) return <Pending {...result} />;
  const reservation = result.value.data;
  return <><Text style={s.copy}>Reservation: {human(reservation.status)} ? Delivery: {human(reservation.deliveryStatus)}</Text><Action title="View donation" onPress={() => router.push({ pathname: '/donor/detail', params: { id: reservation.donationId } })} /><Action title="View delivery" onPress={() => router.push({ pathname: '/donor/delivery', params: { id: reservation.deliveryId } })} /></>;
}
