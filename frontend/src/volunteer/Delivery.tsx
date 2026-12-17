import { DeliveryProgress, DeliveryContact, NavigationButtons } from '../deliveries/Enhancements';
import { ExpiryCountdown } from '../food/ExpiryCountdown';
import { useEffect, useRef, useState } from 'react';
import { contactLinks, navigationLink } from '../deliveries/links';
import { useRoadRoute } from '../deliveries/roadRoute';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  Activity,
  Check,
  Phone,
  Droplets,
  Gauge,
  Radio,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  SensorCard,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog, notifySuccess } from '../components/ui/feedback';
import { amount, label, localTime } from '../food/api';
import { Failure, More, usePages } from '../food/shared';
import { queryClient } from '../lib/query-client';
import {
  deliveryApi,
  keys,
  refreshDeliveries,
  terminal,
  type Delivery,
} from './api';
import { useActive, useDelivery } from './Board';
import { Tracking } from './Tracking';

export function ActivePage({ device = false }: { device?: boolean }) {
  const current = useActive();
  const job = current.data?.data[0];
  return (
    <>
      <PageHeader title={device ? 'Device monitoring' : 'Active delivery'} />
      {current.isPending ? (
        <Skeleton label="Loading active delivery" />
      ) : current.isError ? (
        <Failure error={current.error} retry={current.refetch} />
      ) : job ? (
        <DeliveryContent
          key={job.id}
          id={job.id}
          category={job.category}
          donorName={job.donorName}
          device={device}
        />
      ) : (
        <>
          <EmptyState title="No active delivery" />
          <Link to="/volunteer/tasks">Browse available tasks</Link>
        </>
      )}
    </>
  );
}
export function HistoryPage() {
  const { id } = useParams();
  const { state } = useLocation();
  return (
    <>
      <PageHeader title="Delivery details" />
      <Link to="/volunteer/history">Back to delivery history</Link>
      {id && (
        <DeliveryContent
          key={id}
          id={id}
          category={
            typeof state?.category === 'string' ? state.category : undefined
          }
        />
      )}
    </>
  );
}
function DeliveryContent({
  id,
  category,
  donorName,
  device,
  history,
}: {
  id: string;
  category?: string;
  donorName?: string | null;
  device?: boolean;
  history?: boolean;
}) {
  const q = useDelivery(id);
  if (q.isPending) return <Skeleton label="Loading delivery details" />;
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  const delivery = q.data;
  const ended = terminal.some((s) => s === delivery.status);
  if (history && !ended)
    return (
      <EmptyState
        title="This delivery is still active"
        description="Open Active delivery to follow your assignment."
      />
    );
  if (!device && !ended) return <RiderScreen delivery={delivery} category={category} donorName={donorName} />;
  return (
    <div className="volunteer-stack">
      <Card className="volunteer-panel">
        <Badge>{label(delivery.progressStatus ?? delivery.status)}</Badge>
        <ExpiryCountdown useBy={delivery.useBy} />
        {delivery.mode === 'SIMULATED' && <Badge>Simulated delivery</Badge>}
        <h2>
          {category ? label(category) + ' food' : 'Food donation'} ·{' '}
          {amount(delivery.quantity, delivery.unit)}
        </h2>
        <p>
          Use by{' '}
          <time dateTime={delivery.useBy}>{localTime(delivery.useBy)}</time>
        </p>
        {delivery.volunteer && <p>Assigned volunteer <strong>{delivery.volunteer.displayName || 'Name unavailable'}</strong></p>}
        <p className="volunteer-id">
          Delivery ID <code>{id}</code>
        </p>
        {delivery.donationId && (
          <p className="volunteer-id">
            Donation ID <code>{delivery.donationId}</code>
          </p>
        )}
      </Card>
      {!delivery.iotRequired && <Card><p role="status">IoT monitoring unavailable — manual food safety verification required. Supervised demonstration/testing only.</p></Card>}
      {device ? (
        <>
          {delivery.iotRequired && <DevicePanel delivery={delivery} />}
          <Monitoring delivery={delivery} />
          <Alerts id={id} />
        </>
      ) : (
        <>
          <div className="volunteer-grid">
            <Card className="volunteer-panel">
              <h2>Delivery progress</h2>
          <DeliveryContact delivery={delivery} />
          <NavigationButtons delivery={delivery} />
              <DeliveryProgress delivery={delivery} />
            </Card>
            {!ended && (
              <Card className="volunteer-panel">
                <h2>Pickup and destination</h2>
                <dl className="volunteer-facts">
                  <dt>Donor pickup</dt>
                  <dd>
                    {delivery.pickupAddress ?? 'Pickup address unavailable'}
                    {delivery.donorContact && <p>{delivery.donorContact}</p>}
                  </dd>
                  <dt>Orphanage destination</dt>
                  <dd>
                    {delivery.dropoffAddress ??
                      'Destination address unavailable'}
                    {delivery.recipientContact && (
                      <p>{delivery.recipientContact}</p>
                    )}
                  </dd>
                </dl>
              </Card>
            )}
          </div>
          {!ended && (
            <>
              {delivery.iotRequired && <DevicePanel delivery={delivery} />}
              <DeliveryActions delivery={delivery} />
              <DemoVolunteerHandover delivery={delivery} />
              <Tracking
                id={id}
                pickupAt={delivery.pickupAt}
                allowed={delivery.progressStatus === 'HEADING_TO_PICKUP' || ['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(delivery.status)}
                pickup={
                  delivery.pickupLat === undefined ||
                  delivery.pickupLng === undefined
                    ? undefined
                    : { lat: delivery.pickupLat, lng: delivery.pickupLng }
                }
                destination={
                  delivery.dropoffLat === undefined ||
                  delivery.dropoffLng === undefined
                    ? undefined
                    : { lat: delivery.dropoffLat, lng: delivery.dropoffLng }
                }
              />
            </>
          )}
          <Alerts id={id} />
        </>
      )}
    </div>
  );
}
function RiderScreen({ delivery: d, category, donorName }: { delivery: Delivery; category?: string; donorName?: string | null }) {
  const route = useRoadRoute(d.id, d.pickupLat !== undefined && d.pickupLng !== undefined && d.dropoffLat !== undefined && d.dropoffLng !== undefined);
  const [now, setNow] = useState(Date.now());
  const accepted = d.progress?.steps.find(step => step.id === 'ASSIGNED')?.timestamp;
  useEffect(() => {
    if (!accepted) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, [accepted]);
  const elapsed = accepted && Number.isFinite(Date.parse(accepted)) ? Math.max(0, Math.floor((now - Date.parse(accepted)) / 60000)) : null;
  const eta = route.data?.source === 'volunteer' && route.data.calculatedAt && Number.isFinite(Date.parse(route.data.calculatedAt)) ? new Date(Date.parse(route.data.calculatedAt) + route.data.durationSeconds * 1000) : null;
  const pickupNavigation = navigationLink(d.pickupLat, d.pickupLng);
  const destinationNavigation = navigationLink(d.dropoffLat, d.dropoffLng);
  const progress = d.progress;
  return <div className="rider-screen">
    <Card className="rider-summary">
      <div className="rider-summary-top"><div><span className="rider-eyebrow">YOUR ACTIVE DELIVERY</span><h2>{category ? label(category) + ' food' : 'Food donation'}</h2><p>{amount(d.quantity, d.unit)}</p></div><Badge>{progress?.label ?? label(d.progressStatus ?? d.status)}</Badge></div>
      <div className="rider-metrics"><div><span>Distance</span><strong>{route.data ? `${(route.data.distanceM / 1000).toFixed(1)} km` : 'Unavailable'}</strong></div><div><span>Travel time</span><strong>{route.data ? `${Math.ceil(route.data.durationSeconds / 60)} min` : 'Unavailable'}</strong></div><div><span>Since accepted</span><strong>{elapsed === null ? 'Unavailable' : `${Math.floor(elapsed / 60) ? Math.floor(elapsed / 60) + ' hr ' : ''}${elapsed % 60} min`}</strong></div></div>
      {eta && <p className="rider-muted">Estimated arrival at {route.data?.destination === 'pickup' ? 'pickup' : 'destination'}: <time dateTime={eta.toISOString()}>{eta.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time></p>}
      <div className="rider-stops"><RiderStop title="PICKUP" name={d.donorName || donorName || 'Donor'} address={d.pickupAddress} phone={d.donorContact} /><RiderStop title="DROP-OFF" name={d.recipientName || 'Orphanage'} address={d.dropoffAddress} phone={d.recipientContact} /></div>
      <div className="rider-use-by">Use by <time dateTime={d.useBy}>{localTime(d.useBy)}</time> <ExpiryCountdown useBy={d.useBy} /></div>
    </Card>
    {!d.iotRequired && <div className="rider-safety" role="status"><strong>Manual safety check required</strong><span>IoT monitoring is unavailable. Inspect the food and packaging during this supervised delivery.</span></div>}
    {d.status === 'HOLD' && <div className="rider-safety" role="status"><strong>Delivery on hold</strong><span>{d.holdReason || 'An administrator must review and resume this delivery.'}</span></div>}
    <Card className="rider-progress-card"><div className="rider-section-heading"><div><span className="rider-eyebrow">YOUR JOURNEY</span><h2>Delivery progress</h2></div><strong>{progress?.label ?? label(d.status)}</strong></div>
      {progress ? <ol className="rider-steps">{progress.steps.flatMap(step => step.id === 'DELIVERED' ? [{ id: 'ARRIVED', label: 'Arrived', state: 'pending' as const }, step] : [step]).map((step, index) => <li key={step.id} className={`rider-step is-${step.state}`} aria-current={step.state === 'active' || (step.state === 'blocked' && step.id === progress.phase) ? 'step' : undefined}><span>{step.state === 'completed' ? <Check size={17} aria-hidden="true" /> : index + 1}</span><strong>{step.label}</strong></li>)}</ol> : <p>Detailed progress unavailable.</p>}
      <p className="rider-muted">Arrival is not recorded separately for this delivery.</p>
    </Card>
    <Tracking id={d.id} pickupAt={d.pickupAt} allowed={d.progressStatus === 'HEADING_TO_PICKUP' || ['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(d.status)} pickup={d.pickupLat === undefined || d.pickupLng === undefined ? undefined : { lat: d.pickupLat, lng: d.pickupLng }} destination={d.dropoffLat === undefined || d.dropoffLng === undefined ? undefined : { lat: d.dropoffLat, lng: d.dropoffLng }} />
    <Card className="rider-activity"><div className="rider-section-heading"><div><span className="rider-eyebrow">LATEST UPDATES</span><h2>Delivery activity</h2></div></div><dl>{['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].map(id => { const step = progress?.steps.find(item => item.id === id); return <div key={id}><dt>{id === 'ASSIGNED' ? 'Accepted' : id === 'PICKED_UP' ? 'Picked up' : 'In transit'}</dt><dd>{step?.timestamp ? <time dateTime={step.timestamp}>{localTime(step.timestamp)}</time> : 'Not recorded'}</dd></div>; })}<div><dt>Current update</dt><dd>{progress?.timestamp ? <time dateTime={progress.timestamp}>{localTime(progress.timestamp)}</time> : 'Not recorded'}</dd></div></dl></Card>
    {d.iotRequired && <DevicePanel delivery={d} />}
    <div id="rider-actions"><DeliveryActions delivery={d} /></div>
    <div id="rider-handover"><DemoVolunteerHandover delivery={d} /></div>
    <details className="rider-alerts"><summary>Delivery alerts</summary><Alerts id={d.id} /></details>
    <nav className="rider-action-bar" aria-label="Delivery shortcuts">
      {d.status === 'ASSIGNED' && pickupNavigation && <a href={pickupNavigation} target="_blank" rel="noopener noreferrer">Navigate to pickup</a>}
      {['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(d.status) && destinationNavigation && <a href={destinationNavigation} target="_blank" rel="noopener noreferrer">Navigate to destination</a>}
      {d.permittedActions.includes('pickup') && <a href="#rider-actions">Mark picked up</a>}
      {d.permittedActions.includes('heading') && <a href="#rider-actions">Head to pickup</a>}
      {d.permittedActions.includes('transit') && <a href="#rider-actions">Start transit</a>}
      {d.permittedActions.includes('demo-receipt') && !d.iotRequired && <a href="#rider-handover">Verify delivery OTP</a>}
    </nav>
  </div>;
}
function RiderStop({ title, name, address, phone }: { title: string; name: string; address?: string | null; phone?: string | null }) {
  const links = contactLinks(phone);
  return <div className="rider-stop"><div className="rider-stop-dot" aria-hidden="true" /><div><span className="rider-eyebrow">{title}</span><h3>{name}</h3><p>{address || 'Address unavailable'}</p>{links && <div className="rider-contact"><span><Phone size={14} aria-hidden="true" /> {phone}</span><a href={links.call}>Call</a>{links.whatsapp && <a href={links.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>}</div>}</div></div>;
}
function DevicePanel({ delivery: d }: { delivery: Delivery }) {
  const pairing = useQuery<{ deviceId: string; code: string }>({
    queryKey: keys.pair(d.id),
    enabled: false,
  });
  const assign = useMutation({
    mutationFn: (code: string) => deliveryApi.pair(d.id, code),
    onSuccess: async (result, code) => {
      queryClient.setQueryData(keys.pair(d.id), { ...result, code });
      await refreshDeliveries();
    },
    onError: () => refreshDeliveries(),
  });
  const remove = useMutation({
    mutationFn: () => deliveryApi.unpair(d.id),
    onSettled: () => refreshDeliveries(),
    onSuccess: () =>
      queryClient.removeQueries({ queryKey: keys.pair(d.id), exact: true }),
  });
  const canPair =
    d.status === 'ASSIGNED' && d.permittedActions.includes('pickup');
  return (
    <Card className="volunteer-panel">
      <h2>Assigned device</h2>
      {d.assignment ? (
        <>
          <dl className="volunteer-facts">
            <dt>Device code</dt>
            <dd>{d.assignment.code ?? 'Unavailable'}</dd>
            <dt>Device identifier</dt>
            <dd className="volunteer-id">
              {pairing.data?.code === d.assignment.code
                ? (pairing.data?.deviceId ?? 'Unavailable in delivery details')
                : 'Unavailable in delivery details'}
            </dd>
            <dt>Assignment</dt>
            <dd>{d.assignment.endAt ? 'Ended' : 'Paired'}</dd>
            <dt>Assignment start</dt>
            <dd>{localTime(d.assignment.startAt)}</dd>
            <dt>Device availability</dt>
            <dd>{d.assignment.enabled ? 'Enabled' : 'Disabled'}</dd>
            <dt>Connectivity</dt>
            <dd>Unavailable</dd>
          </dl>
          {canPair && (
            <Button
              variant="secondary"
              disabled={remove.isPending || !navigator.onLine}
              onClick={() => remove.mutate()}
            >
              Unpair device
            </Button>
          )}
        </>
      ) : (
        <>
          <p>No device is paired.</p>
          {canPair && (
            <form
              className="volunteer-actions"
              onSubmit={(e) => {
                e.preventDefault();
                assign.mutate(
                  String(new FormData(e.currentTarget).get('code')).trim(),
                );
              }}
            >
              <label>
                Device code
                <input
                  name="code"
                  required
                  maxLength={80}
                  pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{0,79}"
                />
              </label>
              <Button
                disabled={assign.isPending || !navigator.onLine}
                type="submit"
              >
                {assign.isPending ? 'Pairing…' : 'Pair device'}
              </Button>
            </form>
          )}
        </>
      )}
      {assign.isError && <Failure error={assign.error} />}
      {remove.isError && <Failure error={remove.error} />}
    </Card>
  );
}
const actionLabels = {
  heading: 'Head to pickup',
  transit: 'Start transit',
  pickup: 'Confirm pickup',
  release: 'Release assignment',
  hold: 'Report a concern',
};
function DeliveryActions({ delivery: d }: { delivery: Delivery }) {
  const [safety, setSafety] = useState(false);
  const [identity, setIdentity] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [intact, setIntact] = useState(false);
  const [action, setAction] = useState<keyof typeof actionLabels>();
  const key = useRef('');
  const mutation = useMutation({
    mutationFn: ({
      action,
      reason,
    }: {
      action: keyof typeof actionLabels;
      reason?: string;
    }) => deliveryApi.command(d.id, action, key.current, reason, !d.iotRequired && safety),
    onSuccess: async (_result, variables) => {
      if (variables.action === 'pickup') notifySuccess(`pickup:${d.id}`, 'Pickup confirmed successfully');
      setAction(undefined);
      await refreshDeliveries();
    },
    onError: () => refreshDeliveries(),
  });
  const pickup = d.permittedActions.includes('pickup');
  const open = (value: keyof typeof actionLabels) => {
    key.current = crypto.randomUUID();
    mutation.reset();
    setAction(value);
  };
  return (
    <Card className="volunteer-panel">
      <h2>Delivery actions</h2>
      {pickup && (
        <fieldset>
          <legend>Pickup checklist</legend>
          <label className="volunteer-check">
            <input
              type="checkbox"
              checked={identity}
              onChange={(e) => setIdentity(e.target.checked)}
            />
            I verified the donor and lot
          </label>
          <label className="volunteer-check">
            <input
              type="checkbox"
              checked={packaging}
              onChange={(e) => setPackaging(e.target.checked)}
            />
            I inspected the packaging
          </label>
          <label className="volunteer-check">
            <input
              type="checkbox"
              checked={intact}
              onChange={(e) => setIntact(e.target.checked)}
            />
            The packaging is intact
          </label>
          {!d.iotRequired && <label className="volunteer-check"><input type="checkbox" checked={safety} onChange={e => setSafety(e.target.checked)} />I manually checked the food, storage history and packaging for safety before pickup</label>}
          {d.iotRequired && !d.assignment?.enabled && (
            <p>Pair an enabled device before confirming pickup.</p>
          )}
        </fieldset>
      )}
      {d.status === 'HOLD' && (
        <p role="status">
          On hold. An administrator must review and resume this delivery.
        </p>
      )}
      <div className="volunteer-actions">
        {pickup && (
          <Button
            disabled={
              !identity ||
              !packaging ||
              !intact ||
              (d.iotRequired ? !d.assignment?.enabled : !safety) ||
              mutation.isPending ||
              !navigator.onLine
            }
            onClick={() => open('pickup')}
          >
            Confirm pickup
          </Button>
        )}
        {(['heading', 'transit', 'hold', 'release'] as const)
          .filter((a) => d.permittedActions.includes(a))
          .map((a) => (
            <Button
              key={a}
              variant="secondary"
              disabled={mutation.isPending || !navigator.onLine}
              onClick={() => open(a)}
            >
              {actionLabels[a]}
            </Button>
          ))}
      </div>
      <Dialog
        open={!!action}
        title={action ? actionLabels[action] : 'Delivery action'}
        onClose={() => setAction(undefined)}
      >
        {action && (
          <form
            key={action}
            className="volunteer-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const reason = String(
                new FormData(e.currentTarget).get('reason') ?? '',
              ).trim();
              if (['hold', 'release'].includes(action) && !reason) return;
              mutation.mutate({ action, ...(reason ? { reason } : {}) });
            }}
          >
            {action === 'heading' || action === 'transit' ? <p>{action === 'heading' ? 'Confirm you are heading to the donor pickup.' : 'Confirm you are transporting the inspected lot to the recipient.'}</p> : action === 'pickup' ? (
              <p>Start {d.iotRequired ? "monitored" : "manually verified"} custody for {amount(d.quantity, d.unit)}.</p>
            ) : (
              <label>
                Reason
                <textarea required name="reason" maxLength={500} />
              </label>
            )}
            {mutation.isError && <Failure error={mutation.error} />}
            <Button
              type="submit"
              disabled={
                mutation.isPending || !d.permittedActions.includes(action)
              }
            >
              {mutation.isPending ? 'Saving…' : 'Confirm'}
            </Button>
          </form>
        )}
      </Dialog>
    </Card>
  );
}
function DemoVolunteerHandover({ delivery: d }: { delivery: Delivery }) {
  const [otp, setOtp] = useState('');
  const [inspection, setInspection] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const saved = useRef({ digest: '', key: '' });
  const complete = useMutation({
    mutationFn: () => {
      const body = { quantity: d.quantity, unit: d.unit, otp, inspection: inspection.trim(), manualSafetyConfirmed: true };
      const digest = JSON.stringify(body);
      if (saved.current.digest !== digest) saved.current = { digest, key: crypto.randomUUID() };
      return deliveryApi.handover(d.id, 'demo-receipt', saved.current.key, body);
    },
    onSuccess: async () => { setOtp(''); notifySuccess(`receipt:${d.id}`, 'Delivery completed. Recipient OTP verified'); await refreshDeliveries(); },
    onError: () => refreshDeliveries(),
  });
  if (d.iotRequired || !d.permittedActions.includes('demo-receipt')) return null;
  return <Card className="volunteer-panel"><h2>Verify delivery handover</h2>
    <p>After handing over the food, ask the assigned Orphanage for their four-digit delivery OTP.</p>
    <form className="volunteer-stack" onSubmit={event => { event.preventDefault(); if (confirmed && /^\d{4}$/.test(otp)) complete.mutate(); }}>
      <label>Delivery OTP<input value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4}" maxLength={4} required /></label>
      <label>Handover inspection<textarea required maxLength={1000} value={inspection} onChange={event => setInspection(event.target.value)} /></label>
      <label className="volunteer-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I handed over the food and completed manual food safety checks</label>
      {complete.isError && <Failure error={complete.error} />}
      <Button type="submit" disabled={!confirmed || !inspection.trim() || !/^\d{4}$/.test(otp) || complete.isPending || !navigator.onLine}>Verify OTP and mark delivered</Button>
    </form>
  </Card>;
}

function Alerts({ id }: { id: string }) {
  const q = usePages(keys.alerts(id), (cursor) =>
    deliveryApi.alerts(id, cursor),
  );
  const alerts = q.data?.pages.flatMap((p) => p.data);
  return (
    <Card className="volunteer-panel">
      <h2>Delivery alerts</h2>
      {q.isPending && <Skeleton label="Loading alerts" />}
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      {alerts?.length === 0 && <p>No alerts recorded.</p>}
      <ul>
        {alerts?.map((a) => (
          <li key={a.id}>
            {label(a.cause)} · {label(a.severity)} · {label(a.status)} ·{' '}
            {localTime(a.createdAt)}
          </li>
        ))}
      </ul>
      <More
        more={q.hasNextPage}
        busy={q.isFetchingNextPage}
        next={() => void q.fetchNextPage()}
      />
    </Card>
  );
}
const sensors = [
  ['Temperature (°C)', Thermometer],
  ['Humidity (%)', Droplets],
  ['BME688 gas resistance (Ω)', Wind],
  ['Atmospheric pressure (hPa)', Gauge],
  ['MQ-2 raw ADC', Activity],
  ['Buzzer state', Radio],
] as const;
function Monitoring({ delivery: d }: { delivery: Delivery }) {
  if (!d.iotRequired) return null;
  const risk =
    d.risk === 'HOLD'
      ? 'On hold — review required'
      : d.risk === 'WARNING'
        ? 'Warning — inspect conditions'
        : d.risk === 'MONITORING'
          ? 'Monitoring — no configured anomaly detected'
          : 'Reading unavailable';
  return (
    <>
      <Card className="volunteer-panel">
        <h2>Monitoring status</h2>
        <dl className="volunteer-facts">
          <dt>Last captured reading</dt>
          <dd>
            {d.latestCaptureAt ? localTime(d.latestCaptureAt) : 'Unavailable'}
          </dd>
          <dt>Monitoring quality</dt>
          <dd>{d.quality ? label(d.quality) : 'Unavailable'}</dd>
          <dt>Risk status</dt>
          <dd>{risk}</dd>
        </dl>
      </Card>
      <div className="volunteer-grid">
        {sensors.map(([name, Icon]) => (
          <SensorCard key={name} label={name} icon={Icon} />
        ))}
      </div>
    </>
  );
}
