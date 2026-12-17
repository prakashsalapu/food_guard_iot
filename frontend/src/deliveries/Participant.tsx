import { DeliveryProgress, DeliveryContact, NavigationButtons } from './Enhancements';
import { RouteEstimate, useRoadRoute } from './roadRoute';
import { ExpiryCountdown } from '../food/ExpiryCountdown';
import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import axios from 'axios';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog, notifySuccess } from '../components/ui/feedback';
import { amount, label, localTime, refreshFood } from '../food/api';
import { Failure, More, PrivatePhoto, usePages, useConnection } from '../food/shared';
import {
  deliveryApi,
  keys,
  refreshDeliveries,
  type Delivery,
} from '../volunteer/api';
import type { MapProps } from '../food/MapCanvas';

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
  const [view, setView] = useState<'active' | 'history'>('active');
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
          {(['active', 'history'] as const).map(tab => <button key={tab} type="button" role="tab" aria-selected={view === tab} onClick={() => setView(tab)}>{tab === 'active' ? 'Active' : 'History'}</button>)}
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
          <Card className="delivery-card" key={row.id}>
            <div className="delivery-card-photo">{row.photoId ? <PrivatePhoto id={row.photoId} /> : <span>No photo</span>}</div>
            <div className="delivery-card-body">
              <div className="food-row"><h2>{label(row.category)} food</h2><Badge>{row.progress?.label ?? label(row.status)}</Badge></div>
              <p>{amount(row.quantity, row.unit)}</p>
              <p>Donor: {row.donorName || 'Unavailable'}</p>
              <p>Volunteer: {row.volunteerName || 'Awaiting assignment'}</p>
              <Link to={back(role) + '/' + row.id}>Track delivery ?</Link>
            </div>
          </Card>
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
      <PageHeader
        title={role === 'donor' ? 'Track delivery' : 'Delivery details'}
      />
      <Link to={back(role)}>Back to deliveries</Link>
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
  const [map, setMap] = useState(true);
  const route = useRoadRoute(d.id, map && d.pickupLat !== undefined && d.pickupLng !== undefined && d.dropoffLat !== undefined && d.dropoffLng !== undefined);
  const point = custody && !gps.isError ? gps.data : undefined;
  const markers: NonNullable<MapProps['markers']> = [];
  if (d.pickupLat !== undefined && d.pickupLng !== undefined)
    markers.push({
      point: { lat: d.pickupLat, lng: d.pickupLng },
      label: 'Pickup',
      color: '#047857',
    });
  if (d.dropoffLat !== undefined && d.dropoffLng !== undefined)
    markers.push({
      point: { lat: d.dropoffLat, lng: d.dropoffLng },
      label: 'Destination',
      color: '#2563a1',
    });
  if (point)
    markers.push({ point, label: 'Last volunteer location', color: '#a9431f' });
  const incidents = alerts.data?.pages.flatMap((p) => p.data);
  return (
    <div className="volunteer-stack">
      <Card className="volunteer-panel">
        {!d.iotRequired && <p role="status">IoT monitoring unavailable — manual food safety verification required. Supervised demonstration/testing only.</p>}
        <div className="food-row">
          <Badge>{label(d.progressStatus ?? d.status)}</Badge>
        <ExpiryCountdown useBy={d.useBy} />
          {d.mode === 'SIMULATED' && <Badge>Simulated delivery</Badge>}
        </div>
        <h2>
          {d.category ? label(d.category) + ' food' : 'Food donation'} ·{' '}
          {amount(d.quantity, d.unit)}
        </h2>
        <p>Use by {localTime(d.useBy)}</p>
        {d.volunteer && (
          <p>
            Assigned volunteer <strong>{d.volunteer.displayName || 'Name unavailable'}</strong>
          </p>
        )}
        {d.status === 'AWAITING_CLAIM' && (
          <p>Waiting for a volunteer to claim this delivery.</p>
        )}
        {d.donationId && role === 'donor' && (
          <Link to={'/donor/donations/' + d.donationId}>
            View donation and audit history
          </Link>
        )}
        {d.status === 'HOLD' && (
          <p role="status">
            On hold{d.holdReason ? ': ' + d.holdReason : '.'} Administrator review is required before transport can resume.
          </p>
        )}
      </Card>
      {role === 'orphanage' && <><DemoRecipientCode delivery={d} /><ReceiptActions delivery={d} /></>}
      {role === 'admin' && d.status === 'HOLD' && <><AdminReview delivery={d} /><ReceiptActions delivery={d} /></>}
      <div className="volunteer-grid">
        <Card className="volunteer-panel">
          <h2>Delivery progress</h2>
          <DeliveryContact delivery={d} />
          <DeliveryProgress delivery={d} />
          {d.outcome && (
            <dl className="volunteer-facts">
              <dt>Accepted</dt>
              <dd>{amount(d.outcome.acceptedQuantity, d.outcome.unit)}</dd>
              <dt>Rejected</dt>
              <dd>{amount(d.outcome.rejectedQuantity, d.outcome.unit)}</dd>
              {d.outcome.reason && (
                <>
                  <dt>Reason</dt>
                  <dd>{d.outcome.reason}</dd>
                </>
              )}
              {d.outcome.disposalOutcome && (
                <>
                  <dt>Disposition</dt>
                  <dd>{d.outcome.disposalOutcome}</dd>
                </>
              )}
            </dl>
          )}
        </Card>
        {markers.length > 0 && (
          <Card className="volunteer-panel">
            <h2>Pickup and destination</h2>
            <dl className="volunteer-facts">
              <dt>Pickup</dt>
              <dd>{d.pickupAddress ?? 'Address unavailable'}</dd>
              <dt>Destination</dt>
              <dd>{d.dropoffAddress ?? 'Address unavailable'}</dd>
            </dl>
            {custody && (
              <p>
                {point
                  ? 'Volunteer location ' +
                    localTime(point.capturedAt) +
                    ` ? Accuracy approximately ${Math.round(point.accuracyM)} m` +
                    (point.stale ? ' · Stale' : '')
                  : gps.isPending
                    ? 'Loading volunteer location…'
                    : 'Volunteer location unavailable'}
              </p>
            )}
            {custody && <Button variant="secondary" disabled={gps.isFetching} onClick={() => void gps.refetch()}>Refresh volunteer location</Button>}
            {custody && gps.isError && (
              <Failure error={gps.error} retry={gps.refetch} />
            )}
            <Button
              variant="secondary"
              aria-expanded={map}
              onClick={() => setMap(!map)}
            >
              {map ? 'Hide map' : 'Show map'}
            </Button>
            {map && (
              <Suspense fallback={<Skeleton label="Loading map" />}>
                <MapCanvas markers={markers} routeLines={route.data?.lines} />
              </Suspense>
            )}
            {route.data && <RouteEstimate route={route.data} />}
            {route.isError && <p role="status">Road route is temporarily unavailable.</p>}
            <NavigationButtons delivery={d} />
          </Card>
        )}
      </div>
      <Card className="volunteer-panel">
        <h2>Delivery alerts</h2>
        {alerts.isPending && <Skeleton label="Loading delivery alerts" />}
        {alerts.isError && (
          <Failure error={alerts.error} retry={alerts.refetch} />
        )}
        {incidents?.length === 0 && <p>No alerts recorded.</p>}
        {incidents?.map((a) => (
          <p key={a.id}>
            {label(a.cause)} · {label(a.severity)} · {label(a.status)} ·{' '}
            {localTime(a.createdAt)}
          </p>
        ))}
        <More
          more={alerts.hasNextPage}
          busy={alerts.isFetchingNextPage}
          next={() => void alerts.fetchNextPage()}
        />
      </Card>
    </div>
  );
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
  const [inspection, setInspection] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [code, setCode] = useState<{ value: string; expiresAt: string }>();
  const [now, setNow] = useState(Date.now());
  const [retryAt, setRetryAt] = useState(0);
  const connected = useConnection();
  useEffect(() => { if (!code && !retryAt) return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [code, retryAt]);
  const generate = useMutation({
    mutationFn: () => deliveryApi.receiptCode(d.id, { manualSafetyConfirmed: true, inspection: inspection.trim() }),
    onSuccess: response => {
      const result = response.data.data;
      if (/^\d{4}$/.test(result.demoCode) && typeof result.expiresAt === 'string') setCode({ value: result.demoCode, expiresAt: result.expiresAt });
      setRetryAt(Date.now() + 60000);
    },
  });
  if (d.iotRequired || d.status !== 'IN_TRANSIT') return null;
  const expired = code && Date.parse(code.expiresAt) <= now;
  return <Card className="volunteer-panel"><h2>Delivery OTP for the assigned Orphanage</h2>
    <p>Supervised demo only. After receiving and inspecting the food, share this code with your assigned Volunteer to complete handover. No email is sent.</p>
    <p>IoT monitoring unavailable — manual food safety verification required.</p>
    <label>Recipient food safety inspection<textarea value={inspection} maxLength={1000} onChange={event => setInspection(event.target.value)} /></label>
    <label className="volunteer-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I received and manually inspected the food and packaging</label>
    <Button disabled={!confirmed || !inspection.trim() || !connected || generate.isPending || now < retryAt} onClick={() => generate.mutate()}>Generate delivery OTP</Button>
    {code && !expired && <p role="status">Delivery OTP <strong aria-label="Recipient delivery OTP">{code.value}</strong> · Expires <time dateTime={code.expiresAt}>{localTime(code.expiresAt)}</time>. Single use.</p>}
    {expired && <p role="status">Delivery OTP expired. Generate a new code after checking the food.</p>}
    {generate.isError && <Failure error={generate.error} />}
  </Card>;
}

function ReceiptActions({ delivery: d }: { delivery: Delivery }) {
  const connected = useConnection();
  const [action, setAction] = useState<'receipt' | 'reject'>();
  const [safety, setSafety] = useState(false);
  const [codeMessage, setCodeMessage] = useState('');
  const [resendUntil, setResendUntil] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [form, setForm] = useState({
    inspection: '',
    otp: '',
    reason: '',
    disposalOutcome: '',
  });
  const saved = useRef({ digest: '', key: '' });
  const receipt = d.permittedActions.includes('receipt');
  const reject = d.permittedActions.includes('reject');
  const challenge = useMutation({
    mutationFn: () => deliveryApi.receiptCode(d.id),
    onSuccess: () => setCodeMessage('Code requested. Check your verified email.'),
    onSettled: (_data, error) => {
      if (
        !error ||
        (axios.isAxiosError(error) && error.response?.status === 429)
      ) {
        setResendSeconds(60);
        setResendUntil(Date.now() + 60000);
      }
      void refreshDeliveries();
    },
  });
  useEffect(() => {
    if (!resendUntil) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((resendUntil - Date.now()) / 1000),
      );
      setResendSeconds(remaining);
      if (remaining === 0) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [resendUntil]);
  const command = useMutation({
    mutationFn: (kind: 'receipt' | 'reject') => {
      const base = {
        inspection: form.inspection.trim(),
        quantity: d.quantity,
        unit: d.unit,
      };
      const body =
        kind === 'receipt'
          ? { ...base, otp: form.otp, ...(!d.iotRequired ? { manualSafetyConfirmed: safety } : {}) }
          : {
              ...base,
              reason: form.reason.trim(),
              disposalOutcome: form.disposalOutcome.trim(),
            };
      const digest = JSON.stringify([kind, body]);
      if (saved.current.digest !== digest)
        saved.current = { digest, key: crypto.randomUUID() };
      return deliveryApi.handover(d.id, kind, saved.current.key, body);
    },
    onSuccess: (_result, kind) => {
      if (kind === 'receipt') notifySuccess(`receipt:${d.id}`, 'Delivery completed. Receipt confirmed');
      saved.current = { digest: '', key: '' };
      setAction(undefined);
      setForm({ inspection: '', otp: '', reason: '', disposalOutcome: '' });
    },
    onSettled: () => Promise.all([refreshDeliveries(), refreshFood()]),
  });
  if (
    !['AWAITING_CLAIM', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(
      d.status,
    )
  )
    return null;
  const open = (kind: 'receipt' | 'reject') => {
    command.reset();
    setAction(kind);
  };
  return (
    <Card className="volunteer-panel">
      <h2>Recipient handover</h2>
      {!d.iotRequired && <p role="status">IoT monitoring unavailable — manual food safety verification required.</p>}
      {d.pickupAt && (
        <p>
          Monitoring {d.quality ? label(d.quality) : 'unavailable'}
          {d.latestCaptureAt &&
            ' · Last capture ' + localTime(d.latestCaptureAt)}
        </p>
      )}
      {!receipt && (
        <p role="status">
          {d.status === 'HOLD'
            ? 'Receipt is blocked while delivery is on hold.'
            : !d.iotRequired
              ? 'Verified handover becomes available after pickup and starting transit. Manual food safety inspection and a recipient code are required.'
              : !d.pickupAt
              ? 'Receipt becomes available after pickup and monitoring checks.'
              : 'Receipt is blocked until the backend has current evaluated monitoring and clears the delivery for handover.'}
        </p>
      )}
      <div className="volunteer-actions">
        {receipt && (
          <Button
            disabled={command.isPending || !connected}
            onClick={() => open('receipt')}
          >
            Confirm receipt
          </Button>
        )}
        {reject && (
          <Button
            variant="secondary"
            disabled={command.isPending || !connected}
            onClick={() => open('reject')}
          >
            Reject food
          </Button>
        )}
      </div>
      <Dialog
        open={!!action}
        title={
          action === 'reject' ? 'Reject full lot' : 'Confirm full-lot receipt'
        }
        onClose={() => {
          if (!command.isPending) setAction(undefined);
        }}
      >
        {action && (
          <form
            className="volunteer-stack"
            onSubmit={(e) => {
              e.preventDefault();
              command.mutate(action);
            }}
          >
            <p>
              {amount(d.quantity, d.unit)} · Use by {localTime(d.useBy)}
            </p>
            {!d.iotRequired && action === "receipt" && <label className="volunteer-check"><input type="checkbox" checked={safety} onChange={e => setSafety(e.target.checked)} />I manually inspected the food and packaging and confirm the safety checks for receipt</label>}
            <label>
              Inspection
              <textarea
                required
                maxLength={1000}
                value={form.inspection}
                onChange={(e) =>
                  setForm({ ...form, inspection: e.target.value })
                }
              />
            </label>
            {action === 'receipt' ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={
                    !receipt ||
                    challenge.isPending ||
                    resendSeconds > 0 ||
                    !connected
                  }
                  onClick={() => {
                    setCodeMessage('');
                    challenge.mutate();
                  }}
                >
                  {resendSeconds > 0
                    ? `Resend available in ${resendSeconds}s`
                    : 'Send receipt code'}
                </Button>
                {codeMessage && <p role="status">{codeMessage}</p>}
                {challenge.isError && <Failure error={challenge.error} />}
                <label>
                  Receipt code
                  <input
                    required
                    pattern="[0-9]{6}"
                    maxLength={6}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={form.otp}
                    onChange={(e) => setForm({ ...form, otp: e.target.value })}
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  Reason
                  <textarea
                    required
                    maxLength={1000}
                    value={form.reason}
                    onChange={(e) =>
                      setForm({ ...form, reason: e.target.value })
                    }
                  />
                </label>
                <label>
                  Disposal outcome
                  <textarea
                    required
                    maxLength={1000}
                    value={form.disposalOutcome}
                    onChange={(e) =>
                      setForm({ ...form, disposalOutcome: e.target.value })
                    }
                  />
                </label>
              </>
            )}
            {command.isError && <Failure error={command.error} />}
            <Button
              type="submit"
              disabled={
                !connected ||
                command.isPending ||
                !form.inspection.trim() ||
                (action === 'receipt'
                  ? !receipt || (!d.iotRequired && !safety) || !/^\d{6}$/.test(form.otp)
                  : !reject ||
                    !form.reason.trim() ||
                    !form.disposalOutcome.trim())
              }
            >
              {action === 'receipt' ? 'Record receipt' : 'Record rejection'}
            </Button>
          </form>
        )}
      </Dialog>
    </Card>
  );
}
