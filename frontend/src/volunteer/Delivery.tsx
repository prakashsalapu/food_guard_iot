import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  Activity,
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
import { Dialog } from '../components/ui/feedback';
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
          history
        />
      )}
    </>
  );
}
function DeliveryContent({
  id,
  category,
  device,
  history,
}: {
  id: string;
  category?: string;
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
  return (
    <div className="volunteer-stack">
      <Card className="volunteer-panel">
        <Badge>{label(delivery.status)}</Badge>
        {delivery.mode === 'SIMULATED' && <Badge>Simulated delivery</Badge>}
        <h2>
          {category ? label(category) + ' food' : 'Food donation'} ·{' '}
          {amount(delivery.quantity, delivery.unit)}
        </h2>
        <p>
          Use by{' '}
          <time dateTime={delivery.useBy}>{localTime(delivery.useBy)}</time>
        </p>
        <p className="volunteer-id">
          Delivery ID <code>{id}</code>
        </p>
        {delivery.donationId && (
          <p className="volunteer-id">
            Donation ID <code>{delivery.donationId}</code>
          </p>
        )}
      </Card>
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
              <ol className="volunteer-timeline">
                <li>
                  <strong>Assigned</strong>
                </li>
                <li>
                  <strong>Pickup</strong>
                  <p>
                    {delivery.pickupAt ? (
                      <time dateTime={delivery.pickupAt}>
                        {localTime(delivery.pickupAt)}
                      </time>
                    ) : (
                      'Pickup has not been recorded.'
                    )}
                  </p>
                </li>
                <li>
                  <strong>
                    {ended
                      ? label(delivery.status)
                      : delivery.status === 'HOLD'
                        ? 'On hold'
                        : delivery.pickupAt
                          ? 'In transit'
                          : 'Handover'}
                  </strong>
                  <p>
                    {delivery.completedAt
                      ? localTime(delivery.completedAt)
                      : ended
                        ? 'Completion time unavailable'
                        : delivery.status === 'HOLD'
                          ? 'Administrator review is required.'
                          : 'The recipient records the outcome.'}
                  </p>
                </li>
              </ol>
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
              <Tracking
                id={id}
                pickupAt={delivery.pickupAt}
                allowed={['IN_TRANSIT', 'HOLD'].includes(delivery.status)}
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
  pickup: 'Confirm pickup',
  release: 'Release assignment',
  hold: 'Report a concern',
};
function DeliveryActions({ delivery: d }: { delivery: Delivery }) {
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
    }) => deliveryApi.command(d.id, action, key.current, reason),
    onSuccess: async () => {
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
          {!d.assignment?.enabled && (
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
              !d.assignment?.enabled ||
              mutation.isPending ||
              !navigator.onLine
            }
            onClick={() => open('pickup')}
          >
            Confirm pickup
          </Button>
        )}
        {(['hold', 'release'] as const)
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
              if (action !== 'pickup' && !reason) return;
              mutation.mutate({ action, ...(reason ? { reason } : {}) });
            }}
          >
            {action === 'pickup' ? (
              <p>Start monitored custody for {amount(d.quantity, d.unit)}.</p>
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
