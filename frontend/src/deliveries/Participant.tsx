import { DeliveryTimeline, DeliveryContact, NavigationButtons } from './Enhancements';
import { useRoadRoute } from './roadRoute';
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
import { Failure, More, usePages, useConnection } from '../food/shared';
import {
  deliveryApi,
  keys,
  refreshDeliveries,
  type Delivery,
} from '../volunteer/api';
import type { MapProps } from '../food/MapCanvas';

type Role = 'donor' | 'orphanage';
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
        <Card>
          <label>
            Show deliveries{' '}
            <select
              value={view}
              onChange={(e) =>
                setView(e.target.value === 'history' ? 'history' : 'active')
              }
            >
              <option value="active">Active</option>
              <option value="history">History</option>
            </select>
          </label>
        </Card>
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
          <Card className="volunteer-job" key={row.id}>
            <Badge>{label(row.status)}</Badge>
            <h2>{label(row.category)} food</h2>
            <strong>{amount(row.quantity, row.unit)}</strong>
            <p>Reserved {localTime(row.createdAt)}</p>
            <Link to={back(role) + '/' + row.id}>View delivery</Link>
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
  const custody = d.status === 'IN_TRANSIT' || d.status === 'HOLD';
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
  const [map, setMap] = useState(false);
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
        <div className="food-row">
          <Badge>{label(d.status)}</Badge>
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
            Assigned volunteer <strong>{d.volunteer.displayName}</strong>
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
            On hold. Administrator review is required before transport can
            resume.
          </p>
        )}
      </Card>
      {role === 'orphanage' && <ReceiptActions delivery={d} />}
      <div className="volunteer-grid">
        <Card className="volunteer-panel">
          <h2>Delivery progress</h2>
          <DeliveryContact delivery={d} />
          <DeliveryTimeline delivery={d} />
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
                    (point.stale ? ' · Stale' : '')
                  : gps.isPending
                    ? 'Loading volunteer location…'
                    : 'Volunteer location unavailable'}
              </p>
            )}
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
            {route.data && <p>{(route.data.distanceM / 1000).toFixed(1)} km by road · Estimated driving time {Math.ceil(route.data.durationSeconds / 60)} min. <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Routing by Geoapify</a>. Traffic and stops may change arrival time.</p>}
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

function ReceiptActions({ delivery: d }: { delivery: Delivery }) {
  const connected = useConnection();
  const [action, setAction] = useState<'receipt' | 'reject'>();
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
    onSuccess: () =>
      setCodeMessage('Code requested. Check your verified email.'),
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
          ? { ...base, otp: form.otp }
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
                  ? !receipt || !/^\d{6}$/.test(form.otp)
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
