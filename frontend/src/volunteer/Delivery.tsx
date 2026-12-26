import { DeliveryCompletionBoundary, useDeliveryCompletion } from './DeliverySuccess';
import { updateArrivalState, type ArrivalState } from './arrival';
import { WhatsAppIcon } from '../components/ui/WhatsAppIcon';
import { OtpInput } from '../auth/OtpInput';
import { FoodDetails } from '../food/FoodDisplay';
import { DeliveryProgress, DeliveryContact, NavigationButtons, DeliveryAlert, ManualVerificationNotice, safetyExplanation } from '../deliveries/Enhancements';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { contactLinks } from '../deliveries/links';
import { arrivalEstimate, useRoadRoute } from '../deliveries/roadRoute';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Check,
  Phone,
  Navigation,
  PackageCheck,
  MapPin,
  Clock3,
  UserRound,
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
import { Dialog, DeliverySubmitLabel, notifySuccess } from '../components/ui/feedback';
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
import { useVolunteerGPS } from './VolunteerGPS';

export function ActivePage({ device = false }: { device?: boolean }) {
  const location = useLocation();
  return <DeliveryCompletionBoundary key={location.key}><ActiveDeliveryContent device={device} /></DeliveryCompletionBoundary>;
}
function ActiveDeliveryContent({ device }: { device: boolean }) {
  const [search] = useSearchParams();
  const selectedId = search.get("id");
  const current = useActive();
  const job = current.data?.data[0];
  return (
    <>
      {device && <PageHeader title="Device monitoring" />}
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
    <div className={`volunteer-stack${device ? " volunteer-device-monitoring" : ""}`}>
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
                deliveryStatus={delivery.status}
                id={id}
                routePhase={delivery.pickupAt || ['PICKED_UP', 'IN_TRANSIT'].includes(delivery.status) ? 'dropoff' : 'pickup'}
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
  const route = useRoadRoute(d.id, d.pickupLat !== undefined && d.pickupLng !== undefined && d.dropoffLat !== undefined && d.dropoffLng !== undefined, 'en-IN', true);
  const [now, setNow] = useState(Date.now());
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  const phase = d.status === 'ASSIGNED' ? 'pickup' : 'dropoff';
  const gps = useVolunteerGPS();
  const uploadedGPS = gps.id === d.id && gps.sharing && !gps.permissionDenied && gps.arrivalReadyAt !== undefined;
  const arrivalEnabled = d.progressStatus === 'HEADING_TO_PICKUP' || ['PICKED_UP', 'IN_TRANSIT'].includes(d.status);
  const arrival = useQuery({ queryKey: ['private', 'delivery-arrival', d.id, phase, gps.arrivalReadyAt ?? 'acquiring'], queryFn: () => deliveryApi.arrival(d.id), enabled: arrivalEnabled && uploadedGPS, refetchInterval: arrivalEnabled && uploadedGPS ? 5000 : false, retry: false });
  const [arrivalState, setArrivalState] = useState<ArrivalState>({ status: 'unavailable', awayCount: 0, updatedAt: 0 });
  useEffect(() => { setArrivalState({ status: 'unavailable', awayCount: 0, updatedAt: 0 }); }, [d.id, phase, gps.arrivalReadyAt]);
  useEffect(() => {
    if (!arrival.data || !arrival.dataUpdatedAt) return;
    setArrivalState(previous => updateArrivalState(previous, arrival.data.status, arrival.dataUpdatedAt));
  }, [arrival.data, arrival.dataUpdatedAt]);
  const arrivalAllowed = uploadedGPS && !!gps.capturedAt && now - Date.parse(gps.capturedAt) <= 15000 && (gps.accuracyM ?? Infinity) <= 20 && !document.hidden && navigator.onLine && now - arrivalState.updatedAt <= 15000 && arrivalState.status === 'arrived' && arrival.data?.status === 'arrived';
  const arrivalNotice = arrivalEnabled && uploadedGPS && now - arrivalState.updatedAt <= 15000 && (arrivalAllowed || arrivalState.status === 'away') ? <div role="status"><strong>{arrivalAllowed ? (phase === 'pickup' ? 'Arrived at pickup' : 'Arrived at drop-off') : arrivalState.status === 'away' && uploadedGPS && now - arrivalState.updatedAt <= 15000 ? (phase === 'pickup' ? 'Outside pickup radius' : 'Outside drop-off radius') : 'Checking location…'}</strong></div> : null;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const progress = d.progress;
  const pickupPhase = d.status === 'ASSIGNED';
  const person = pickupPhase ? d.donorName || donorName : d.recipientName;
  const contact = contactLinks(pickupPhase ? d.donorContact : d.recipientContact);
  const step = (id: string) => progress?.steps.find(item => item.id === id);
  const timeline = [{ label: 'Head to pickup', data: step('HEADING_TO_PICKUP'), icon: Navigation }, { label: 'Collect food', data: step('PICKED_UP'), icon: PackageCheck }, { label: 'Deliver food', data: step('IN_TRANSIT'), icon: MapPin }];
  const primary = d.permittedActions.includes('pickup') ? { href: '#rider-actions', label: 'Confirm pickup' } : d.permittedActions.includes('heading') ? { href: '#rider-actions', label: 'Head to pickup' } : d.permittedActions.includes('transit') ? { href: '#rider-actions', label: 'Start transit' } : d.permittedActions.includes('volunteer-receipt') ? { href: '#rider-handover', label: 'Verify delivery OTP' } : undefined;
  return <div className="rider-screen">
    <Tracking deliveryStatus={d.status} arrived={phase === 'dropoff' && arrivalAllowed} navigationNotice={arrivalNotice} id={d.id} routePhase={d.pickupAt || ['PICKED_UP', 'IN_TRANSIT'].includes(d.status) ? 'dropoff' : 'pickup'} pickupAt={d.pickupAt} allowed={d.progressStatus === 'HEADING_TO_PICKUP' || ['PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(d.status)} pickup={d.pickupLat === undefined || d.pickupLng === undefined ? undefined : { lat: d.pickupLat, lng: d.pickupLng }} destination={d.dropoffLat === undefined || d.dropoffLng === undefined ? undefined : { lat: d.dropoffLat, lng: d.dropoffLng }} journeyPanel={(diagnostics, trackingLive) => { const eta = d.status === 'HOLD' || !trackingLive || route.isError ? null : arrivalEstimate(route.data, now); return <section className="rider-summary-card">
      <div className="rider-summary-heading"><span>Current delivery</span><h2>{progress?.label ?? label(d.status)}</h2></div>
      <div className="rider-summary-metrics"><span><Clock3 size={17} aria-hidden="true" /><span><small>{eta ? 'Live ETA' : route.data ? 'Last travel time (stale)' : 'ETA'}</small><strong>{eta ? <time dateTime={eta.toISOString()}>{eta.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time> : route.data ? `${Math.ceil(route.data.durationSeconds / 60)} min` : 'Unavailable'}</strong></span></span><span><MapPin size={17} aria-hidden="true" /><span><small>{route.data && !eta ? 'Last distance (stale)' : 'Distance'}</small><strong>{route.data ? route.data.distanceM < 1000 ? `${Math.round(route.data.distanceM)} m` : `${(route.data.distanceM / 1000).toFixed(1)} km` : 'Unavailable'}</strong></span></span></div>
      {progress ? <ol className="rider-timeline" aria-label="Delivery progress">{timeline.map(item => { const state = item.data?.state ?? 'pending'; const Icon = state === 'completed' ? Check : item.icon; return <li key={item.label} className={`is-${state}`} aria-current={state === 'active' || state === 'blocked' ? 'step' : undefined}><span aria-hidden="true"><Icon size={16} /></span><strong>{item.label}</strong><small>{state === 'completed' ? 'Completed' : state === 'active' ? 'In progress' : state === 'blocked' ? 'On hold' : 'Coming up'}</small></li>; })}</ol> : <p>Delivery progress unavailable.</p>}

      <div className="rider-contact-row"><span className="rider-contact-avatar"><UserRound size={20} aria-hidden="true" /></span><div><strong>{person || (pickupPhase ? 'Donor unavailable' : 'Recipient unavailable')}</strong><small>{pickupPhase ? 'Donor' : 'Recipient'}</small></div>{contact && <a href={contact.call} aria-label="Call contact"><Phone size={19} /></a>}{contact?.whatsapp && <a href={contact.whatsapp} target="_blank" rel="noopener noreferrer" aria-label="Message contact on WhatsApp"><WhatsAppIcon size={19} /></a>}</div>
      {d.status === 'HOLD' && <div className="rider-safety" role="status"><strong>Delivery on hold</strong><span>{d.permittedActions.includes('manual-resume') ? 'Inspect the food and packaging before resuming.' : d.holdReason ? safetyExplanation(d.holdReason) : 'Safety review and an authorized resolution are required.'}</span></div>}
      <div className="rider-primary">{primary?.href === '#rider-handover' ? <DemoVolunteerHandover delivery={d} arrivalAllowed={arrivalAllowed} /> : primary && <a className="rider-primary-link" href={primary.href}>{primary.label}</a>}</div>
      <button type="button" className="rider-route-link" onClick={() => setRouteDetailsOpen(true)}>Route and location details</button><Dialog open={routeDetailsOpen} delivery icon={<MapPin size={24} aria-hidden="true" />} title="Route and location details" onClose={() => setRouteDetailsOpen(false)}><dl className="food-display-facts"><dt>Pickup address</dt><dd>{d.pickupAddress || "Unavailable"}</dd><dt>Delivery address</dt><dd>{d.dropoffAddress || "Unavailable"}</dd></dl>{diagnostics}</Dialog>
    </section>; }} />
    <Alerts id={d.id} hideEmpty />
    <div className="rider-safety-actions">
      {(!d.assignment || d.monitoringAvailability) && <ManualVerificationNotice />}
      <div id="rider-actions"><DeliveryActions delivery={d} compact arrivalAllowed={arrivalAllowed} /></div>
    </div>
    <div className="rider-details-grid">
    <div className="rider-details-column">
    <RiderSection title="Food details" className="rider-food-card"><FoodDetails food={{ ...d, pickupAddress: undefined }} /></RiderSection>
    <RiderSection title="Delivery activity"><ol className="rider-activity-timeline">{['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].map(id => { const recorded = progress?.steps.find(item => item.id === id); return <li key={id}><span aria-hidden="true" /><div><strong>{id === 'ASSIGNED' ? 'Accepted' : id === 'PICKED_UP' ? 'Picked up' : 'In transit'}</strong><small>{recorded?.timestamp ? <time dateTime={recorded.timestamp}>{localTime(recorded.timestamp)}</time> : 'Not recorded'}</small></div></li>; })}</ol></RiderSection>
    </div>
    <div className="rider-details-column">
    <RiderSection title="Pickup and drop-off"><div className="rider-stops"><RiderStop title="PICKUP" name={d.donorName || donorName || 'Donor'} address={d.pickupAddress} phone={d.donorContact} /><RiderStop title="DROP-OFF" name={d.recipientName || 'Orphanage'} address={d.dropoffAddress} phone={d.recipientContact} /></div></RiderSection>
    <DevicePanel delivery={d} compact />
    </div>
    </div>
  </div>;
}
function RiderSection({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`rider-secondary ${className}`}><h2>{title}</h2><div className="rider-secondary-content">{children}</div></section>;
}

function RiderStop({ title, name, address, phone }: { title: string; name: string; address?: string | null; phone?: string | null }) {
  const links = contactLinks(phone);
  return <div className="rider-stop"><MapPin className="rider-stop-icon" size={19} aria-hidden="true" /><div><span className="rider-eyebrow">{title}</span><h3>{name}</h3><p>{address || 'Address unavailable'}</p>{links && <div className="rider-contact"><span><Phone size={14} aria-hidden="true" /> {phone}</span><a href={links.call} aria-label={`Call ${name}`}><Phone size={16} /></a>{links.whatsapp && <a href={links.whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Message ${name} on WhatsApp`}><WhatsAppIcon size={16} /></a>}</div>}</div></div>;
}
export function DevicePanel({ delivery: d, compact = false }: { delivery: Delivery; compact?: boolean }) {
  const pairing = useQuery<{ deviceId?: string; code?: string } | null>({
    queryKey: keys.pair(d.id),
    queryFn: async () => {
      const delivery = await deliveryApi.detail(d.id);
      return delivery.assignment ? { code: delivery.assignment.code } : null;
    },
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
    <Card className={compact ? `volunteer-panel rider-device${!d.assignment && !canPair ? ' rider-device--empty' : ''}` : "volunteer-panel"}>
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
function DeliveryActions({ delivery: d, compact = false, arrivalAllowed = false }: { delivery: Delivery; compact?: boolean; arrivalAllowed?: boolean }) {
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
  const concernOnly = compact && !pickup && d.permittedActions.includes('hold') && !d.permittedActions.some(item => ['heading', 'transit', 'release', 'manual-resume'].includes(item));
  if (compact && !action && !pickup && !d.permittedActions.some(item => ['heading', 'transit', 'hold', 'release', 'manual-resume'].includes(item))) return null;
  return (
    <Card className={`volunteer-panel delivery-action-panel${concernOnly ? ' rider-concern-only' : ''}`}>
      {!concernOnly && <div className="delivery-action-heading">
        <span className="delivery-action-icon" aria-hidden="true"><Check size={20} /></span>
        <h2>Delivery actions</h2>
      </div>}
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
              !arrivalAllowed ||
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
      <Dialog delivery icon={action === "transit" || action === "heading" ? <Navigation size={24} aria-hidden="true" /> : <PackageCheck size={24} aria-hidden="true" />} busy={mutation.isPending}
        open={!!action}
        title={action ? actionLabels[action] : 'Delivery action'}
        onClose={() => { if (!mutation.isPending) setAction(undefined); }}
      >
        {action && (
          <form
            key={action}
            className="volunteer-stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (mutation.isPending) return;
              const reason = String(
                new FormData(e.currentTarget).get('reason') ?? '',
              ).trim();
              if (['hold', 'release', 'manual-resume'].includes(action) && !reason) return;
              if (action === 'manual-resume' && !safety) return;
              if (action === 'pickup' && (!arrivalAllowed || !navigator.onLine)) return;
              mutation.mutate({ action, ...(reason ? { reason } : {}) });
            }}
          >
            <dl className="food-display-facts"><dt>Food</dt><dd>{d.description || label(d.category ?? "Food")}</dd><dt>Quantity</dt><dd>{amount(d.quantity, d.unit)}</dd></dl>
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
            <div className="fg-delivery-dialog-actions"><Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => setAction(undefined)}>Cancel</Button><Button
              type="submit"
              disabled={
                mutation.isPending || !navigator.onLine || (action === 'pickup' && !arrivalAllowed) || !d.permittedActions.includes(action) || (action === 'manual-resume' && !safety)
              }
            >
              <DeliverySubmitLabel pending={mutation.isPending} pendingText="Saving…">Confirm</DeliverySubmitLabel>
            </Button></div>
          </form>
        )}
      </Dialog>
    </Card>
  );
}
export function DemoVolunteerHandover({ delivery: d, arrivalAllowed = false }: { delivery: Delivery; arrivalAllowed?: boolean }) {
  const recordCompletion = useDeliveryCompletion();
  const [otp, setOtp] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const saved = useRef({ digest: '', key: '' });
  const complete = useMutation({
    mutationFn: () => {
      const body = { otp };
      const digest = JSON.stringify(body);
      if (saved.current.digest !== digest) saved.current = { digest, key: crypto.randomUUID() };
      return deliveryApi.handover(d.id, 'volunteer-receipt', saved.current.key, body);
    },
    onSuccess: async (response) => { if (response.data?.data?.id === d.id && response.data.data.status === 'DELIVERED') recordCompletion({ ...d, status: 'DELIVERED' }); setOtp(''); setDialogOpen(false); notifySuccess(`receipt:${d.id}`, 'Delivery completed. Recipient OTP verified'); await refreshDeliveries(); },
    onError: () => refreshDeliveries(),
  });
  if (!d.permittedActions.includes('volunteer-receipt')) return null;
  return <><Button className="rider-primary-link" disabled={!arrivalAllowed} onClick={() => setDialogOpen(true)}>Verify delivery OTP</Button><Dialog delivery subtitle="Verify the recipient's delivery OTP" busy={complete.isPending} open={dialogOpen} title="Delivery confirmation" onClose={() => setDialogOpen(false)}><div className="volunteer-handover">
    <form className="volunteer-handover__form" onSubmit={event => { event.preventDefault(); if (arrivalAllowed && navigator.onLine && /^\d{6}$/.test(otp)) complete.mutate(); }}>
      <div className="volunteer-handover__section"><div className="volunteer-handover__step"><span>1</span><div><h3>Enter delivery OTP</h3><p>Ask the assigned orphanage for their six-digit code after handover.</p></div></div><div className="volunteer-handover__otp"><OtpInput value={otp} onChange={setOtp} /></div><p className="volunteer-handover__hint">You can type or paste the code.</p></div>
      <div className="volunteer-handover__footer">{complete.isError && <Failure error={complete.error} />}<div className="fg-delivery-dialog-actions"><Button type="button" variant="secondary" disabled={complete.isPending} onClick={() => setDialogOpen(false)}>Cancel</Button><Button type="submit" disabled={!arrivalAllowed || !/^\d{6}$/.test(otp) || complete.isPending || !navigator.onLine}><DeliverySubmitLabel pending={complete.isPending} pendingText="Verifying…">Confirm delivery</DeliverySubmitLabel></Button></div>{!navigator.onLine && <p role="status">Reconnect to complete this delivery.</p>}</div>
    </form>
  </div></Dialog></>;
}

function Alerts({ id, hideEmpty = false }: { id: string; hideEmpty?: boolean }) {
  const q = usePages(keys.alerts(id), (cursor) =>
    deliveryApi.alerts(id, cursor),
  );
  const alerts = q.data?.pages.flatMap((p) => p.data);
  if (hideEmpty && !q.isPending && !q.isError && alerts?.length === 0) return null;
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
  ['BME688 gas resistance (Î©)', Wind],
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

