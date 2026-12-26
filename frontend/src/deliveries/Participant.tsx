import { WhatsAppIcon } from '../components/ui/WhatsAppIcon';
import { FoodCard, FoodDetails } from '../food/FoodDisplay';
import './participant-detail.css';
import { DeliveryProgress, DeliveryAlert, safetyExplanation } from './Enhancements';
import { arrivalEstimate, GoogleMapsAttribution, useRoadRoute, useTrackingClock, isFreshLocation } from './roadRoute';
import { routeProgress } from '../volunteer/navigation';
import { lazy, Suspense, useEffect, useMemo, useState, useRef } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Clock3, ShieldCheck, LocateFixed, MapPin, Phone } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { DeliverySubmitLabel, Dialog } from '../components/ui/feedback';
import { amount, label, localTime, refreshFood } from '../food/api';
import { Failure, More, usePages, useConnection } from '../food/shared';
import {
  deliveryApi,
  keys,
  refreshDeliveries,
  type Delivery,
} from '../volunteer/api';
import type { MapProps } from '../food/MapCanvas';
import { contactLinks } from './links';

type Role = 'donor' | 'orphanage' | 'admin';
const MapCanvas = lazy(() => import('../food/MapCanvas'));
const back = (role: Role) => '/' + role + '/deliveries';
export function ParticipantDeliveries({
  role,
  received = false,
}: {
  role: Role;
  received?: boolean;
}) {
  const [search, setSearch] = useSearchParams();
  const initial = search.get('view');
  const view: 'tracking' | 'history' | 'review' = initial === 'history' || initial === 'review' ? initial : 'tracking';
  const setView = (value: string) => setSearch(current => { const next = new URLSearchParams(current); next.set('view', value); return next; });
  const filters = received
    ? ({ view: 'history', status: 'DELIVERED' } as const)
    : { view };
  const q = usePages([...keys.list(filters), 'participant', role], (cursor) =>
    deliveryApi.list(filters, cursor),
  );
  const rows = q.data?.pages.flatMap((p) => p.data);
  return (
    <>
      <PageHeader
        title={
          received
            ? 'Received donations'
            : role === 'donor'
              ? 'Delivery tracking'
              : 'Incoming deliveries'
        }
      />
      {!received && (
        <div className="delivery-tabs" role="tablist" aria-label="Delivery views">
          {(['tracking', 'history', 'review'] as const).map(tab => <button key={tab} type="button" role="tab" aria-selected={view === tab} onClick={() => setView(tab)}>{tab === 'tracking' ? 'Active' : tab === 'history' ? 'History' : 'Safety review'}</button>)}
        </div>
      )}
      {q.isPending && <Skeleton label="Loading deliveries" />}
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      {!q.isError && rows?.length === 0 && (
        <EmptyState
          title={
            received ? 'No received donations' : 'No deliveries in this view'
          }
        />
      )}
      <div className="volunteer-grid">
        {rows?.map((row) => (
          <FoodCard key={row.id} food={row} href={back(role) + '/' + row.id}>
            <p>Donor: {row.donorName || 'Unavailable'}</p>
            <p>Volunteer: {row.volunteerName || 'Awaiting assignment'}</p>
            <Link className="fg-button fg-button--primary" to={back(role) + '/' + row.id}>View delivery</Link>
          </FoodCard>
        ))}
      </div>
      <More
        more={q.hasNextPage}
        busy={q.isFetchingNextPage}
        next={() => void q.fetchNextPage()}
      />
    </>
  );
}
export function ParticipantDetail({ role }: { role: Role }) {
  const id = useParams().id!;
  const q = useQuery({
    queryKey: keys.detail(id),
    queryFn: () => deliveryApi.detail(id),
    refetchInterval: 10000,
    gcTime: 0,
  });
  return (
    <>
      <div className="participant-page-header"><Link className="delivery-back-link" to={back(role)}><ArrowLeft size={16} aria-hidden="true" />Back</Link><h1>{role === 'donor' ? 'Track delivery' : 'Delivery details'}</h1>{q.data && <span className="participant-header-status">{q.data.progress?.label ?? label(q.data.status)}</span>}</div>
      {q.isPending ? (
        <Skeleton label="Loading delivery" />
      ) : q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : (
        <DeliveryContent key={id} role={role} delivery={q.data} />
      )}
    </>
  );
}
function DeliveryContent({
  role,
  delivery: d,
}: {
  role: Role;
  delivery: Delivery;
}) {
  const custody = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(d.status);
  const now = useTrackingClock();
  const gps = useQuery({
    queryKey: keys.location(d.id),
    queryFn: () => deliveryApi.latest(d.id),
    enabled: custody,
    refetchInterval: 15000,
    gcTime: 0,
  });
  const alerts = usePages(keys.alerts(d.id), (cursor) =>
    deliveryApi.alerts(d.id, cursor),
  );
  const [recenterRequest, setRecenterRequest] = useState(0);
  const route = useRoadRoute(d.id, d.pickupLat !== undefined && d.pickupLng !== undefined && d.dropoffLat !== undefined && d.dropoffLng !== undefined);
  const point = custody && !gps.isError ? gps.data : undefined;
  const fresh = point && !point.stale && point.accuracyM <= 50 && now - Date.parse(point.capturedAt) <= 15000 && isFreshLocation(point.capturedAt, now);
  const progress = useMemo(() => fresh && point && route.data ? routeProgress(point, route.data.lines[0] ?? [], route.data.steps ?? [], route.data.durationSeconds) : undefined, [fresh, point, route.data]);
  const onRoute = progress && point && !route.isError && route.data?.calculatedAt && now - Date.parse(route.data.calculatedAt) < 60000 && progress.offRouteM <= Math.max(35, point.accuracyM * 2) ? progress : undefined;
  const routeLines = useMemo(() => onRoute ? [onRoute.remainingLine] : route.data?.lines, [onRoute, route.data?.lines]);
  const pointLat = point?.lat, pointLng = point?.lng;
  const markers = useMemo<NonNullable<MapProps['markers']>>(() => [
    ...(d.pickupLat !== undefined && d.pickupLng !== undefined ? [{ point: { lat: d.pickupLat, lng: d.pickupLng }, label: 'Pickup', kind: 'pickup' as const, color: '#047857' }] : []),
    ...(d.dropoffLat !== undefined && d.dropoffLng !== undefined ? [{ point: { lat: d.dropoffLat, lng: d.dropoffLng }, label: 'Destination', kind: 'dropoff' as const, color: '#2563a1' }] : []),
    ...(pointLat !== undefined && pointLng !== undefined ? [{ point: { lat: pointLat, lng: pointLng }, kind: 'volunteer' as const, stale: !fresh, label: fresh ? 'Volunteer - Live GPS' : 'Volunteer - Stale GPS', color: fresh ? '#047857' : '#a9431f' }] : []),
  ], [d.pickupLat, d.pickupLng, d.dropoffLat, d.dropoffLng, pointLat, pointLng, fresh]);
  const incidents = alerts.data?.pages.flatMap((p) => p.data);
  const eta = d.status === 'HOLD' || !fresh || route.isError ? null : onRoute ? new Date(now + onRoute.seconds * 1000) : !progress ? arrivalEstimate(route.data, now) : null;
  return <div className={`participant-detail participant-detail--${role}`}>
    <div className="participant-hero">
      <section className="participant-map" aria-label="Delivery map">
        {markers.length > 0 ? <>
          {<Suspense fallback={<Skeleton label="Loading map" />}><MapCanvas markers={markers} routeLines={routeLines} routeEndpoints={{ origin: fresh && point ? { lat: point.lat, lng: point.lng } : undefined, destination: route.data?.destination === 'pickup' && d.pickupLat !== undefined && d.pickupLng !== undefined ? { lat: d.pickupLat, lng: d.pickupLng } : route.data?.destination === 'dropoff' && d.dropoffLat !== undefined && d.dropoffLng !== undefined ? { lat: d.dropoffLat, lng: d.dropoffLng } : undefined }} viewportKey={[d.id, d.progressStatus === 'HEADING_TO_PICKUP' ? 'pickup' : 'dropoff', d.pickupLat, d.pickupLng, d.dropoffLat, d.dropoffLng].join(':')} recenterRequest={recenterRequest} /></Suspense>}
          <div className="participant-gps-status" role="status">{fresh ? 'Live GPS' : point ? 'GPS unavailable' : 'Waiting for GPS'}</div><div className="participant-map-controls"><Button variant="secondary" aria-label="Recenter map" onClick={() => setRecenterRequest(value => value + 1)}><LocateFixed size={20} /></Button></div>
        </> : <p role="status">Delivery locations are unavailable.</p>}
      </section>
      <Card className="volunteer-panel participant-summary">
        <h2>Delivery activity</h2>
        <div className="participant-tracking-metrics">
          <div><span>Status</span><strong className="participant-status">{d.progress?.label ?? label(d.status)}</strong></div>
          <div><span>{eta ? 'Arriving in' : route.data ? 'Last travel time (stale)' : 'ETA'}</span><strong>{eta ? `${Math.ceil((eta.getTime() - now) / 60000)} min` : route.data ? `${Math.ceil(route.data.durationSeconds / 60)} min` : 'Unavailable'}</strong></div>
          <div><span>{onRoute ? 'Distance' : route.data ? 'Last distance (stale)' : 'Distance'}</span><strong>{onRoute ? `${(onRoute.remainingM / 1000).toFixed(1)} km` : route.data ? `${(route.data.distanceM / 1000).toFixed(1)} km` : 'Unavailable'}</strong></div>
        </div>
        <DeliveryProgress delivery={d} inlineEvents hideStatus />
        {d.status === 'HOLD' && <p role="status">On hold{d.holdReason ? ': ' + safetyExplanation(d.holdReason) : '.'} Safety review and an authorized resolution are required before transport can resume.</p>}
        {d.status === 'AWAITING_CLAIM' && <p>Waiting for a volunteer to claim this delivery.</p>}
        {d.volunteer && <p className="participant-volunteer">Volunteer: {d.volunteer.displayName || 'Name unavailable'}</p>}
        {d.mode === 'SIMULATED' && <p role="status">Simulated delivery</p>}
        {route.data && <p className="participant-route-source">{route.data.source === 'pickup' ? 'Pickup-to-destination route' : eta ? 'Live GPS route' : 'Last calculated GPS route'} - <GoogleMapsAttribution /></p>}
        {route.isError && <p role="status">Road route is temporarily unavailable.</p>}
      </Card>
    </div>
    {role === 'orphanage' && <div className="participant-verification"><DemoRecipientCode delivery={d} /><ReceiptActions delivery={d} /></div>}
    {role === 'admin' && d.status === 'HOLD' && <><AdminReview delivery={d} /><ReceiptActions delivery={d} /></>}
    <div className="participant-details-grid">
      <section className="participant-card participant-food rider-food-card"><h2>Food details</h2><div className="rider-secondary-content"><FoodDetails food={{ ...d, pickupAddress: undefined }}>{d.donationId && role === 'donor' && <Link to={'/donor/donations/' + d.donationId}>View donation and audit history</Link>}</FoodDetails></div></section>
      <Card className="volunteer-panel participant-card participant-locations"><h2>Pickup and destination</h2>{[{ label: 'Pickup', name: d.donorName || 'Donor', address: d.pickupAddress, phone: role === 'donor' ? undefined : d.donorContact }, { label: 'Destination', name: d.recipientName || 'Recipient', address: d.dropoffAddress, phone: role === 'orphanage' ? undefined : d.recipientContact }].map(stop => { const links = contactLinks(stop.phone); return <div className="participant-stop" key={stop.label}><MapPin size={19} aria-hidden="true" /><div><small>{stop.label}</small><strong>{stop.name}</strong><span>{stop.address ?? 'Address unavailable'}</span>{links && <div className="participant-stop-actions"><a href={links.call} aria-label={`Call ${stop.name}`}><Phone size={17} /></a>{links.whatsapp && <a href={links.whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Message ${stop.name} on WhatsApp`}><WhatsAppIcon size={17} /></a>}</div>}</div></div>; })}</Card>
      {d.outcome && <Card className="volunteer-panel participant-card"><h2>Delivery outcome</h2><dl className="volunteer-facts"><dt>Accepted</dt><dd>{amount(d.outcome.acceptedQuantity, d.outcome.unit)}</dd><dt>Rejected</dt><dd>{amount(d.outcome.rejectedQuantity, d.outcome.unit)}</dd>{d.outcome.reason && <><dt>Reason</dt><dd>{d.outcome.reason}</dd></>}{d.outcome.disposalOutcome && <><dt>Disposition</dt><dd>{d.outcome.disposalOutcome}</dd></>}</dl></Card>}
      <Card className="volunteer-panel participant-card participant-alerts"><h2>Delivery alerts</h2>{alerts.isPending && <Skeleton label="Loading delivery alerts" />}{alerts.isError && <Failure error={alerts.error} retry={alerts.refetch} />}{incidents?.length === 0 && <p>No active alerts.</p>}{incidents?.map(a => <DeliveryAlert key={a.id} alert={a} />)}<More more={alerts.hasNextPage} busy={alerts.isFetchingNextPage} next={() => void alerts.fetchNextPage()} /></Card>
      <Card className="volunteer-panel participant-card participant-monitoring"><h2>IoT monitoring</h2><p>{d.assignment ? `${d.assignment.code || 'Assigned device'} - ${d.assignment.enabled ? 'Enabled' : 'Disabled'}${d.assignment.endAt ? ' - Assignment ended' : ''}` : 'No device paired - Manual verification'}</p>{d.monitoringAvailability && <p>{label(d.monitoringAvailability)}</p>}{d.latestCaptureAt && <p>Last reading: {localTime(d.latestCaptureAt)}</p>}{d.quality && <p>Quality: {label(d.quality)}</p>}{d.risk && <p>Risk: {label(d.risk)}</p>}</Card>
    </div>
  </div>;

}

function AdminReview({ delivery: d }: { delivery: Delivery }) {
  const [inspection, setInspection] = useState('');
  const [disposition, setDisposition] = useState('');
  const key = useRef(crypto.randomUUID());
  const connected = useConnection();
  const resume = useMutation({
    mutationFn: () => deliveryApi.resume(d.id, key.current, { inspection: inspection.trim(), disposition: disposition.trim() }),
    onSuccess: async () => { key.current = crypto.randomUUID(); await refreshDeliveries(); },
    onError: () => refreshDeliveries(),
  });
  return <Card className="volunteer-panel"><h2>Review delivery hold</h2>
    <p>Review the hold and inspect the food before resuming. Other unresolved safety concerns must be cleared first.</p>
    {!d.permittedActions.includes('resume') && <p role="status">Resume is blocked by an unresolved safety or monitoring condition.</p>}
    <form className="volunteer-stack" onSubmit={event => { event.preventDefault(); if (inspection.trim() && disposition.trim()) resume.mutate(); }}>
      <label>Inspection<textarea required maxLength={1000} value={inspection} onChange={event => { setInspection(event.target.value); key.current = crypto.randomUUID(); }} /></label>
      <label>Disposition<textarea required maxLength={1000} value={disposition} onChange={event => { setDisposition(event.target.value); key.current = crypto.randomUUID(); }} /></label>
      {resume.isError && <Failure error={resume.error} />}
      <Button type="submit" disabled={!connected || !d.permittedActions.includes('resume') || !inspection.trim() || !disposition.trim() || resume.isPending}>Resume delivery</Button>
    </form></Card>;
}

export function DemoRecipientDashboard({ id }: { id: string }) {
  const detail = useQuery({ queryKey: keys.detail(id), queryFn: () => deliveryApi.detail(id) });
  return detail.data ? <DemoRecipientCode delivery={detail.data} /> : null;
}

export function DemoRecipientCode({ delivery: d }: { delivery: Delivery }) {
  const [confirmed, setConfirmed] = useState(false);
  const [code, setCode] = useState<{ value: string; expiresAt: string }>();
  const [now, setNow] = useState(Date.now());
  const [retryAt, setRetryAt] = useState(0);
  const connected = useConnection();
  useEffect(() => { if (!code && !retryAt) return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [code, retryAt]);
  const generate = useMutation({
    mutationFn: () => deliveryApi.receiptCode(d.id, { manualSafetyConfirmed: true }),
    onSuccess: response => {
      const result = response.data.data;
      setNow(Date.now());
      if (/^\d{6}$/.test(result.deliveryCode) && typeof result.expiresAt === 'string') setCode({ value: result.deliveryCode, expiresAt: result.expiresAt });
      setRetryAt(Date.now() + 60000);
    },
  });
  if (d.status !== 'IN_TRANSIT') return null;
  const expired = code && Date.parse(code.expiresAt) <= now;
  const remainingSeconds = code ? Math.max(0, Math.ceil((Date.parse(code.expiresAt) - now) / 1000)) : 0;
  const remaining = `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  return <Card className="volunteer-panel recipient-otp">
    <div className="recipient-otp__header">
      <span className="recipient-otp__icon"><ShieldCheck size={22} aria-hidden="true" /></span>
      <div><span className="recipient-otp__eyebrow">SECURE HANDOVER</span><h2>Delivery verification</h2><p>Confirm the food is safe before completing the handover.</p></div>
    </div>
    <div className="recipient-otp__body">
      <div className="recipient-otp__inspection">
        <label className="recipient-otp__check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>I have received and inspected the food.</span></label>
      </div>
      <div className="recipient-otp__handover">
        
        {code && !expired ? <div className="recipient-otp__code-panel" role="status"><span className="recipient-otp__code-label">YOUR DELIVERY OTP</span><strong aria-label="Recipient delivery OTP" className="recipient-otp__digits">{code.value.split('').map((digit, index) => <span key={index} aria-hidden="true">{digit}</span>)}</strong><span className="recipient-otp__expiry"><Clock3 size={15} aria-hidden="true" /> Expires in {remaining}</span></div> : null}
        {expired && <p className="recipient-otp__expired" role="status">Delivery OTP expired. Generate a new code after checking the food.</p>}
        <Button className="recipient-otp__button" disabled={!confirmed || !connected || generate.isPending || now < retryAt} onClick={() => generate.mutate()}>{generate.isPending ? 'Generating OTP...' : code ? 'Generate a new OTP' : 'Generate delivery OTP'}<ArrowRight size={17} aria-hidden="true" /></Button>
        {retrySeconds > 0 && <p className="recipient-otp__hint">You can request a new code in {retrySeconds}s.</p>}
        {!connected && <p className="recipient-otp__hint" role="status">Reconnect to generate a delivery OTP.</p>}
        {generate.isError && <Failure error={generate.error} />}
      </div>
    </div>
  </Card>;
}

function ReceiptActions({ delivery: d }: { delivery: Delivery }) {
  const connected = useConnection();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ inspection: '', reason: '', disposalOutcome: '' });
  const saved = useRef({ digest: '', key: '' });
  const reject = d.permittedActions.includes('reject');
  const command = useMutation({
    mutationFn: () => {
      const body = { inspection: form.inspection.trim(), quantity: d.quantity, unit: d.unit, reason: form.reason.trim(), disposalOutcome: form.disposalOutcome.trim() };
      const digest = JSON.stringify(body);
      if (saved.current.digest !== digest) saved.current = { digest, key: crypto.randomUUID() };
      return deliveryApi.handover(d.id, 'reject', saved.current.key, body);
    },
    onSuccess: () => { saved.current = { digest: '', key: '' }; setOpen(false); setForm({ inspection: '', reason: '', disposalOutcome: '' }); },
    onSettled: () => Promise.all([refreshDeliveries(), refreshFood()]),
  });
  if (!reject) return null;
  return <Card className="volunteer-panel participant-rejection">
    <Button variant="danger" disabled={command.isPending || !connected} onClick={() => { command.reset(); setOpen(true); }}>Reject food</Button>
    <Dialog delivery subtitle="Record your food safety inspection" busy={command.isPending} open={open} title="Reject food" onClose={() => { if (!command.isPending) setOpen(false); }}>
      <form className="volunteer-stack receipt-dialog-form" onSubmit={event => { event.preventDefault(); command.mutate(); }}>
        <p>{amount(d.quantity, d.unit)} - Use by {localTime(d.useBy)}</p>
        <label>Inspection<textarea required maxLength={1000} value={form.inspection} onChange={event => setForm({ ...form, inspection: event.target.value })} /></label>
        <label>Reason<textarea required maxLength={1000} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
        <label>Disposal outcome<textarea required maxLength={1000} value={form.disposalOutcome} onChange={event => setForm({ ...form, disposalOutcome: event.target.value })} /></label>
        {command.isError && <Failure error={command.error} />}
        <div className="fg-delivery-dialog-actions"><Button type="button" variant="secondary" disabled={command.isPending} onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={!connected || command.isPending || !form.inspection.trim() || !form.reason.trim() || !form.disposalOutcome.trim()}><DeliverySubmitLabel pending={command.isPending} pendingText="Recording…">Record rejection</DeliverySubmitLabel></Button></div>
      </form>
    </Dialog></Card>;
}
