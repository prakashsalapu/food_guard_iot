import { OtpInput } from '../auth/OtpInput';
import { FoodDetails } from '../food/FoodDisplay';
import { DeliveryProgress, DeliveryContact, NavigationButtons, DeliveryStageNotice, DeliveryAlert, safetyExplanation } from '../deliveries/Enhancements';
import { ExpiryCountdown } from '../food/ExpiryCountdown';
import { useEffect, useRef, useState } from 'react';
import { contactLinks, navigationLink } from '../deliveries/links';
import { arrivalEstimate, useRoadRoute } from '../deliveries/roadRoute';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Check,
  Phone,
  Droplets,
  Gauge,
  Radio,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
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
  applyPickupConfirmation,
  keys,
  refreshDeliveries,
  terminal,
  type Delivery,
} from './api';
import { useActive, useDelivery } from './Board';
import { Tracking } from './Tracking';

export function ActivePage({ device = false }: { device?: boolean }) {
  const [search] = useSearchParams();
  const selectedId = search.get("id");
  const current = useActive();
  const job = current.data?.data[0];
  return (
    <>
      <PageHeader title={device ? 'Device monitoring' : 'Active delivery'} />
      {selectedId ? <DeliveryContent key={selectedId} id={selectedId} device={device} /> : current.isPending ? (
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
        <Card className="volunteer-no-delivery">
          <EmptyState title="No active delivery" />
          <Link className="fg-button fg-button--primary" to="/volunteer/tasks">Browse available tasks</Link>
        </Card>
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
      <Link className="delivery-back-link" to="/volunteer/history"><ArrowLeft size={16} aria-hidden="true" />Back to delivery history</Link>
      {id && (
        <DeliveryContent
          history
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
      <FoodDetails food={delivery}>{delivery.mode === "SIMULATED" && <p role="status">Simulated delivery</p>}</FoodDetails>
      {(!delivery.assignment || delivery.monitoringAvailability) && <Card><p role="status">Manual verification</p></Card>}
      {device ? (
        <>
          <DevicePanel delivery={delivery} />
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
              <DevicePanel delivery={delivery} />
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
function RiderScreen({ delivery: d, donorName }: { delivery: Delivery; category?: string; donorName?: string | null }) {
  const route = useRoadRoute(d.id, d.pickupLat !== undefined && d.pickupLng !== undefined && d.dropoffLat !== undefined && d.dropoffLng !== undefined);
  const [now, setNow] = useState(Date.now());
  const accepted = d.progress?.steps.find(step => step.id === 'ASSIGNED')?.timestamp;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = accepted && Number.isFinite(Date.parse(accepted)) ? Math.max(0, Math.floor((now - Date.parse(accepted)) / 60000)) : null;
  const eta = d.status === 'HOLD' ? null : arrivalEstimate(route.data, now);
  const pickupNavigation = navigationLink(d.pickupLat, d.pickupLng);
  const destinationNavigation = navigationLink(d.dropoffLat, d.dropoffLng);
  const progress = d.progress;
  return <div className="rider-screen">
    <Card className="rider-summary">
      <FoodDetails food={d}>{d.mode === "SIMULATED" && <p role="status">Simulated delivery</p>}</FoodDetails>

      <div className="rider-metrics"><div><span>Distance</span><strong>{route.data ? `${(route.data.distanceM / 1000).toFixed(1)} km` : 'Unavailable'}</strong></div><div><span>Travel time</span><strong>{route.data ? `${Math.ceil(route.data.durationSeconds / 60)} min` : 'Unavailable'}</strong></div><div><span>Since accepted</span><strong>{elapsed === null ? 'Unavailable' : `${Math.floor(elapsed / 60) ? Math.floor(elapsed / 60) + ' hr ' : ''}${elapsed % 60} min`}</strong></div></div>
      {eta && <p className="rider-muted">Estimated arrival at {route.data?.destination === 'pickup' ? 'pickup' : 'destination'}: <time dateTime={eta.toISOString()}>{eta.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time></p>}
      <div className="rider-stops"><RiderStop title="PICKUP" name={d.donorName || donorName || 'Donor'} address={d.pickupAddress} phone={d.donorContact} /><RiderStop title="DROP-OFF" name={d.recipientName || 'Orphanage'} address={d.dropoffAddress} phone={d.recipientContact} /></div>
      <div className="rider-use-by">Use by <time dateTime={d.useBy}>{localTime(d.useBy)}</time> <ExpiryCountdown useBy={d.useBy} /></div>
    </Card>
    {(!d.assignment || d.monitoringAvailability) && <div className="rider-safety" role="status"><strong>Manual verification</strong><span>Inspect the food and packaging for safety.</span></div>}
    {d.status === 'HOLD' && <div className="rider-safety" role="status"><strong>Delivery on hold</strong><span>{d.permittedActions.includes('manual-resume') ? 'Inspect the food and packaging, then use the manual inspection action to continue.' : d.holdReason ? safetyExplanation(d.holdReason) : 'Safety review and an authorized resolution are required before delivery can resume.'}</span></div>}
    <Card className="rider-progress-card"><div className="rider-section-heading"><div><span className="rider-eyebrow">YOUR JOURNEY</span><h2>Delivery progress</h2></div><strong>{d.status === 'PICKED_UP' ? 'Picked Up' : progress?.label ?? label(d.status)}</strong></div>
      <DeliveryStageNotice delivery={d} />
      {progress ? <ol className="rider-steps" aria-label="Delivery progress">{progress.steps.map((step, index) => <li key={step.id} className={`rider-step is-${step.state}`} aria-current={step.state === 'active' || (step.state === 'blocked' && step.id === progress.phase) ? 'step' : undefined}><span>{step.state === 'completed' ? <Check size={17} aria-hidden="true" /> : index + 1}</span><strong>{step.id === 'HEADING_TO_PICKUP' && step.state === 'completed' ? 'Headed to pickup' : step.label}</strong></li>)}</ol> : <p>Detailed progress unavailable.</p>}
      <p className="rider-muted">Arrival is not recorded separately for this delivery.</p>
    </Card>
    <Tracking id={d.id} pickupAt={d.pickupAt} allowed={d.progressStatus === 'HEADING_TO_PICKUP' || ['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(d.status)} pickup={d.pickupLat === undefined || d.pickupLng === undefined ? undefined : { lat: d.pickupLat, lng: d.pickupLng }} destination={d.dropoffLat === undefined || d.dropoffLng === undefined ? undefined : { lat: d.dropoffLat, lng: d.dropoffLng }} />
    <Card className="rider-activity"><div className="rider-section-heading"><div><span className="rider-eyebrow">LATEST UPDATES</span><h2>Delivery activity</h2></div></div><dl>{['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].map(id => { const step = progress?.steps.find(item => item.id === id); return <div key={id}><dt>{id === 'ASSIGNED' ? 'Accepted' : id === 'PICKED_UP' ? 'Picked up' : 'In transit'}</dt><dd>{step?.timestamp ? <time dateTime={step.timestamp}>{localTime(step.timestamp)}</time> : 'Not recorded'}</dd></div>; })}<div><dt>Current update</dt><dd>{progress?.timestamp ? <time dateTime={progress.timestamp}>{localTime(progress.timestamp)}</time> : 'Not recorded'}</dd></div></dl></Card>
    <DevicePanel delivery={d} />
    <div id="rider-actions"><DeliveryActions delivery={d} /></div>
    <div id="rider-handover"><DemoVolunteerHandover delivery={d} /></div>
    <details className="rider-alerts"><summary>Delivery alerts</summary><Alerts id={d.id} /></details>
    <nav className="rider-action-bar" aria-label="Delivery shortcuts">
      {d.status === 'ASSIGNED' && pickupNavigation && <a href={pickupNavigation} target="_blank" rel="noopener noreferrer">Navigate to pickup</a>}
      {['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(d.status) && destinationNavigation && <a href={destinationNavigation} target="_blank" rel="noopener noreferrer">Navigate to destination</a>}
      {d.permittedActions.includes('pickup') && <a href="#rider-actions">Mark picked up</a>}
      {d.permittedActions.includes('heading') && <a href="#rider-actions">Head to pickup</a>}
      {d.permittedActions.includes('transit') && <a href="#rider-actions">Start transit</a>}
      {d.permittedActions.includes('volunteer-receipt') && <a href="#rider-handover">Verify delivery OTP</a>}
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
      <h2>IoT device (Optional)</h2>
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
  'manual-resume': 'Resume after manual inspection',
};
function DeliveryActions({ delivery: d }: { delivery: Delivery }) {
  const [safety, setSafety] = useState(false);
  const [identity, setIdentity] = useState(false);
  const [packaging, setPackaging] = useState(false);
  const [intact, setIntact] = useState(false);
  const [action, setAction] = useState<keyof typeof actionLabels>();
  const key = useRef('');
  const mutation = useMutation({
    mutationFn: async ({
      action,
      reason,
    }: {
      action: keyof typeof actionLabels;
      reason?: string;
    }) => { const result = action === 'manual-resume' ? await deliveryApi.manualResume(d.id, key.current, reason ?? '') : await deliveryApi.command(d.id, action, key.current, reason, safety); return { data: result.data }; },
    onSuccess: async (result, variables) => {
      if (variables.action === 'pickup') await applyPickupConfirmation(d.id, result.data.data);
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
    <Card className="volunteer-panel delivery-action-panel">
      <div className="delivery-action-heading">
        <span className="delivery-action-icon" aria-hidden="true"><Check size={20} /></span>
        <h2>Delivery actions</h2>
      </div>
      {pickup && (
        <fieldset className="delivery-pickup-checklist">
          <legend>Pickup checklist</legend>
          <label className="volunteer-check">
            <input
              type="checkbox"
              checked={identity}
              onChange={(e) => setIdentity(e.target.checked)}
            />
            I verified the donor and food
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
          <label className="volunteer-check"><input type="checkbox" checked={safety} onChange={e => setSafety(e.target.checked)} />I manually checked the food, storage conditions and packaging for safety before pickup</label>
        </fieldset>
      )}
      {d.status === 'HOLD' && !d.permittedActions.includes('manual-resume') && (
        <p role="status">
          On hold. Safety review and an authorized resolution are required before delivery can resume.
        </p>
      )}
      <div className="volunteer-actions">
        {pickup && (
          <Button
            disabled={
              !identity ||
              !packaging ||
              !intact ||
              !safety ||
              mutation.isPending ||
              !navigator.onLine
            }
            onClick={() => open('pickup')}
          >
            Confirm pickup
          </Button>
        )}
        {(['heading', 'transit', 'hold', 'release', 'manual-resume'] as const)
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
              if (['hold', 'release', 'manual-resume'].includes(action) && !reason) return;
              if (action === 'manual-resume' && !safety) return;
              mutation.mutate({ action, ...(reason ? { reason } : {}) });
            }}
          >
            {action === 'heading' || action === 'transit' ? <p>{action === 'heading' ? 'Confirm you are heading to the donor pickup.' : 'Confirm you are transporting the inspected food to the recipient.'}</p> : action === 'pickup' ? (
              <p>Start {d.assignment ? "monitored" : "manually verified"} custody for {amount(d.quantity, d.unit)}.</p>
            ) : action === 'manual-resume' ? (
              <><label>Describe the food, storage conditions and packaging inspection<textarea required name="reason" maxLength={500} /></label><label className="volunteer-check"><input type="checkbox" checked={safety} onChange={e => setSafety(e.target.checked)} required />I inspected the food, storage conditions and packaging and confirm they are safe to continue</label></>
            ) : (
              <label>
                Reason
                <textarea required name="reason" maxLength={500} />
              </label>
            )}
            {mutation.isError && <div className="delivery-command-error"><Failure error={mutation.error} /><p>Current delivery status: <strong>{d.progress?.label ?? label(d.status)}</strong>. Close this dialog and review the latest delivery details and alerts before trying again.</p></div>}
            <Button
              type="submit"
              disabled={
                mutation.isPending || !d.permittedActions.includes(action) || (action === 'manual-resume' && !safety)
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
  const saved = useRef({ digest: '', key: '' });
  const complete = useMutation({
    mutationFn: () => {
      const body = { otp };
      const digest = JSON.stringify(body);
      if (saved.current.digest !== digest) saved.current = { digest, key: crypto.randomUUID() };
      return deliveryApi.handover(d.id, 'volunteer-receipt', saved.current.key, body);
    },
    onSuccess: async () => { setOtp(''); notifySuccess(`receipt:${d.id}`, 'Delivery completed. Recipient OTP verified'); await refreshDeliveries(); },
    onError: () => refreshDeliveries(),
  });
  if (!d.permittedActions.includes('volunteer-receipt')) return null;
  return <Card className="volunteer-panel volunteer-handover">
    <div className="volunteer-handover__header"><span className="volunteer-handover__icon"><ShieldCheck size={22} aria-hidden="true" /></span><div><span className="volunteer-handover__eyebrow">SECURE HANDOVER</span><h2>Complete delivery</h2><p>Verify the handover after the recipient has received and inspected the food.</p></div></div>
    <form className="volunteer-handover__form" onSubmit={event => { event.preventDefault(); if (/^\d{6}$/.test(otp)) complete.mutate(); }}>
      <div className="volunteer-handover__section"><div className="volunteer-handover__step"><span>1</span><div><h3>Enter delivery OTP</h3><p>Ask the assigned orphanage for their six-digit code after handover.</p></div></div><div className="volunteer-handover__otp"><OtpInput value={otp} onChange={setOtp} /></div><p className="volunteer-handover__hint">You can type or paste the code.</p></div>
      <div className="volunteer-handover__footer">{complete.isError && <Failure error={complete.error} />}<Button type="submit" disabled={!/^\d{6}$/.test(otp) || complete.isPending || !navigator.onLine}>{complete.isPending ? 'Verifying?' : 'Verify & Complete Delivery'}<ArrowRight size={17} aria-hidden="true" /></Button>{!navigator.onLine && <p role="status">Reconnect to complete this delivery.</p>}</div>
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
        {alerts?.map(a => <DeliveryAlert key={a.id} alert={a} />)}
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
  if (!d.assignment) return <Card><p role="status">Manual verification</p></Card>;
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
