import { foodAmount, foodDate } from '@/lib/food-display';
import { Text, TextInput } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';

import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { Action, Heading, PageBody, Panel, Pending, human, s, useResource } from '@/components/foodguard/DonorUI';
import { canCancelReservation } from '@/lib/orphanage-rules';

type RequestDetail = { donationId: string; deliveryId: string; status: string; deliveryStatus: string; quantity: string; unit: string; createdAt: string };
export default function RequestDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { request } = useAuth();
  const item = useResource(useCallback(() => request<{ data: RequestDetail }>('/v1/requests/' + encodeURIComponent(id)), [request, id]));
  const row = item.value?.data;
  const deliveryId = row?.deliveryId;
  const delivery = useResource(useCallback(() => deliveryId ? request<{ data: { status: string } }>('/v1/deliveries/' + encodeURIComponent(deliveryId)) : Promise.resolve(undefined), [request, deliveryId]));
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancel = async () => {
    if (!row || !reason.trim() || busy) return;
    setBusy(true); setError('');
    try { await request('/v1/deliveries/' + encodeURIComponent(row.deliveryId) + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: reason.trim() }) }); setOpen(false); item.retry(); delivery.retry(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not cancel reservation.'); item.retry(); delivery.retry(); }
    finally { setBusy(false); }
  };
  const canCancel = !!row && canCancelReservation(row.status, delivery.value?.data.status);
  return <PageBody><Text style={s.copy} onPress={() => router.back()}>← Back to requests</Text><Heading title="Request details" subtitle="" />
    {!row ? <Pending {...item} /> : <Panel title={row.status === 'ACCEPTED' ? 'Reserved food' : 'Food request'}><Text style={s.copy}>Food quantity: {foodAmount(row.quantity, row.unit)}</Text><Text style={s.copy}>Requested: {foodDate(row.createdAt)}</Text><Text style={s.copy}>Request acceptance: {human(row.status)}</Text><Text style={s.copy}>Delivery assignment: {human(delivery.value?.data.status ?? row.deliveryStatus)}</Text><Action title="View delivery" onPress={() => router.push({ pathname: '/orphanage/delivery', params: { id: row.deliveryId } })} /><Action title="View donation" onPress={() => router.push({ pathname: '/orphanage/food', params: { id: row.donationId } })} />
      {canCancel && !open && <Action title="Cancel reservation" onPress={() => setOpen(true)} />}
      {canCancel && open && <><Text style={s.copy}>Release the reservation before pickup?</Text><TextInput style={s.input} accessibilityLabel="Reason" placeholder="Reason" maxLength={500} value={reason} onChangeText={setReason} /><Action title={busy ? 'Cancelling…' : 'Confirm cancellation'} disabled={busy || !reason.trim()} onPress={() => void cancel()} /><Action title="Keep reservation" disabled={busy} onPress={() => setOpen(false)} /></>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!delivery.error && <Pending {...delivery} />}
    </Panel>}
  </PageBody>;
}
