import { RecipientOTP } from '@/components/foodguard/RecipientOTP';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { ParticipantTracking, TrackingLoading, TrackingSection } from '@/components/foodguard/ParticipantTracking';
import { foodAmount, foodDate } from '@/lib/food-display';
import { Text, TextInput } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useAuth } from '@/lib/auth';
import { ContactActions } from '@/components/foodguard/ContactActions';
import { Action, Panel, Pending, human, s, useResource, type Page } from '@/components/foodguard/DonorUI';

type Delivery = { id: string; description?: string; status: string; progressStatus?: string; quantity: string; unit: string; useBy: string; pickupLat?: number; pickupLng?: number; dropoffLat?: number; dropoffLng?: number; pickupAddress?: string; dropoffAddress?: string; donorName?: string | null; donorContact?: string | null; recipientName?: string | null; permittedActions: string[]; volunteer?: { displayName: string | null } | null; holdReason?: string | null; assignment?: { code?: string; enabled: boolean; endAt: string | null } | null; monitoringAvailability?: string | null; latestCaptureAt?: string | null; quality?: string | null; risk?: string; progress?: { label: string; steps: { id: string; label: string; state: string; timestamp: string | null }[] } };
type Incident = { id: string; severity: string; status: string; cause: string; createdAt: string };
export default function DeliveryDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecipientDelivery key={id} id={id} />;
}
function RecipientDelivery({ id }: { id: string }) {
  const { request } = useAuth();
  const path = '/v1/deliveries/' + encodeURIComponent(id);
  const detail = useResource(useCallback(() => request<{ data: Delivery }>(path), [request, path]), true);
  const alerts = useResource(useCallback(() => request<Page<Incident>>(path + '/alerts'), [request, path]));
  useWorkflowRefresh(() => { detail.retry(); alerts.retry(); });
  const [confirmed, setConfirmed] = useState(false);
  const [code, setCode] = useState<{ value: string; expiresAt: string }>();
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [inspection, setInspection] = useState('');
  const [reason, setReason] = useState('');
  const [disposal, setDisposal] = useState('');
  const rejection = useRef({ digest: '', key: '' });
  useEffect(() => { if (!code && !retryAt) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [code, retryAt]);
  const generate = async () => {
    if (!confirmed || busy || Date.now() < retryAt) return;
    setBusy(true); setError('');
    try { const response = await request<{ data: { deliveryCode: string; expiresAt: string } }>(path + '/receipt-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manualSafetyConfirmed: true }) });
      if (!/^\d{6}$/.test(response.data.deliveryCode) || !Number.isFinite(Date.parse(response.data.expiresAt))) throw new Error('Unexpected delivery code response.');
      setCode({ value: response.data.deliveryCode, expiresAt: response.data.expiresAt }); setRetryAt(Date.now() + 60000); setNow(Date.now());
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not generate delivery OTP.'); }
    finally { setBusy(false); }
  };
  const d = detail.value?.data.id === id ? detail.value.data : undefined;
  const reject = async () => {
    if (!d || !d.permittedActions?.includes('reject') || busy || !inspection.trim() || !reason.trim() || !disposal.trim()) return;
    const body = { inspection: inspection.trim(), reason: reason.trim(), disposalOutcome: disposal.trim(), quantity: d.quantity, unit: d.unit };
    const digest = JSON.stringify(body);
    if (rejection.current.digest !== digest) rejection.current = { digest, key: Crypto.randomUUID() };
    setBusy(true); setError('');
    try { await request(path + '/reject', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': rejection.current.key }, body: digest }); rejection.current = { digest: '', key: '' }; setRejectOpen(false); detail.retry(); alerts.retry(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not record rejection.'); detail.retry(); }
    finally { setBusy(false); }
  };
  return !d ? <TrackingLoading {...detail} /> : <ParticipantTracking delivery={d} path={path}>
      {d.status === 'HOLD' && <Text style={s.error}>On hold{d.holdReason ? ': ' + d.holdReason : '.'} Safety review and an authorized resolution are required before transport can resume.</Text>}
      {d.status === 'AWAITING_CLAIM' && <Text style={s.copy}>Waiting for a volunteer to claim this delivery.</Text>}

      {d.status === 'IN_TRANSIT' && <RecipientOTP confirmed={confirmed} onConfirm={() => setConfirmed(!confirmed)} code={code} now={now} retryAt={retryAt} busy={busy} error={error} onGenerate={() => void generate()} />}
      {d.permittedActions?.includes('reject') && <Panel compact title="Reject food">{!rejectOpen ? <Action destructive title="Reject food" onPress={() => setRejectOpen(true)} /> : <><Text style={s.copy}>Record your food safety inspection</Text><TextInput accessibilityLabel="Inspection" style={s.input} placeholder="Inspection" value={inspection} onChangeText={setInspection} maxLength={1000} multiline /><TextInput accessibilityLabel="Reason" style={s.input} placeholder="Reason" value={reason} onChangeText={setReason} maxLength={1000} multiline /><TextInput accessibilityLabel="Disposal outcome" style={s.input} placeholder="Disposal outcome" value={disposal} onChangeText={setDisposal} maxLength={1000} multiline /><Action destructive title={busy ? 'Recording…' : 'Record rejection'} disabled={busy || !inspection.trim() || !reason.trim() || !disposal.trim()} onPress={() => void reject()} /><Action title="Cancel" disabled={busy} onPress={() => setRejectOpen(false)} /></>}{!!error && <Text style={s.error}>{error}</Text>}</Panel>}
      <TrackingSection title="Food details"><Text style={s.heading}>{d.description || 'Food donation'}</Text><Text style={s.copy}>{foodAmount(d.quantity, d.unit)}</Text></TrackingSection>
      <TrackingSection title="Pickup and destination"><Text style={s.heading}>Pickup · {d.donorName || 'Donor'}</Text><Text style={s.copy}>{d.pickupAddress || 'Address unavailable'}</Text><ContactActions name={d.donorName || 'donor'} phone={d.donorContact} /><Text style={s.heading}>Destination · {d.recipientName || 'Recipient'}</Text><Text style={s.copy}>{d.dropoffAddress || 'Address unavailable'}</Text></TrackingSection>
      <Panel compact title="Delivery alerts">{!alerts.value ? <Pending {...alerts} /> : alerts.value.data.length ? alerts.value.data.map(a => <Text key={a.id} style={s.copy}>{human(a.severity)} · {human(a.status)} · {human(a.cause)} · {foodDate(a.createdAt)}</Text>) : <Text style={s.copy}>No active alerts.</Text>}</Panel>
      <Panel compact title="IoT monitoring"><Text style={s.copy}>{d.assignment ? `${d.assignment.code || 'Assigned device'} · ${d.assignment.enabled ? 'Enabled' : 'Disabled'}${d.assignment.endAt ? ' · Assignment ended' : ''}` : 'No device paired · Manual verification'}</Text>{d.monitoringAvailability && <Text style={s.copy}>{human(d.monitoringAvailability)}</Text>}{d.latestCaptureAt && <Text style={s.copy}>Last reading: {foodDate(d.latestCaptureAt)}</Text>}{d.quality && <Text style={s.copy}>Quality: {human(d.quality)}</Text>}{d.risk && <Text style={s.copy}>Risk: {human(d.risk)}</Text>}</Panel>
  </ParticipantTracking>;
}
