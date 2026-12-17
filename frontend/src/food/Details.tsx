import { ExpiryCountdown } from './ExpiryCountdown';
import { useEffect, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import axios from 'axios';
import {
  Badge,
  Button,
  Card,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog, notifySuccess } from '../components/ui/feedback';
import {
  amount,
  foodApi,
  foodKeys,
  label,
  localTime,
  refreshFood,
  type Food,
} from './api';
import {
  ConnectionNotice,
  Failure,
  More,
  PrivatePhoto,
  useConnection,
  usePages,
} from './shared';
import { Requests, type Workspace } from './Lists';

function Action({
  title,
  description,
  reason = false,
  perform,
  done,
  disabled = false,
}: {
  title: string;
  description: string;
  reason?: boolean;
  perform: (reason: string) => Promise<unknown>;
  done?: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [why, setWhy] = useState('');
  const online = useConnection();
  const mutation = useMutation({
    mutationFn: () => perform(why.trim()),
    onSuccess: async () => {
      setOpen(false);
      setWhy('');
      await refreshFood();
      done?.();
    },
    onError: async (e) => {
      if (
        axios.isAxiosError(e) &&
        [403, 404, 409].includes(e.response?.status ?? 0)
      )
        await refreshFood();
    },
  });
  return (
    <>
      <Button
        variant={reason ? 'secondary' : 'primary'}
        disabled={disabled || !online || mutation.isPending}
        onClick={() => {
          mutation.reset();
          setOpen(true);
        }}
      >
        {title}
      </Button>
      <Dialog
        open={open}
        title={title}
        onClose={() => {
          if (!mutation.isPending) setOpen(false);
        }}
      >
        <p>{description}</p>
        {reason && (
          <label>
            Reason
            <textarea
              maxLength={500}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              required
            />
          </label>
        )}
        {mutation.isError && <Failure error={mutation.error} />}
        <Button
          disabled={
            disabled || !online || mutation.isPending || (reason && !why.trim())
          }
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? 'Saving…' : 'Confirm ' + title.toLowerCase()}
        </Button>
      </Dialog>
      {mutation.isError && !open && <Failure error={mutation.error} />}
    </>
  );
}
function History({ id }: { id: string }) {
  const q = usePages(foodKeys.history(id), (cursor) =>
    foodApi.history(id, cursor),
  );
  return (
    <Card>
      <h2>Donation history</h2>
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Skeleton />
      ) : (
        <>
          <ol className="food-timeline">
            {q.data.pages
              .flatMap((p) => p.data)
              .map((e) => (
                <li key={e.id}>
                  <strong>
                    {e.fromState ? label(e.fromState) + ' → ' : ''}
                    {e.toState ? label(e.toState) : 'Event'}
                  </strong>
                  <p>{e.reason}</p>
                  <time dateTime={e.occurredAt}>{localTime(e.occurredAt)}</time>
                </li>
              ))}
          </ol>
          <More
            more={q.hasNextPage}
            busy={q.isFetchingNextPage}
            next={q.fetchNextPage}
          />
        </>
      )}
    </Card>
  );
}
function useDeadline(iso?: string) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!iso) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = Date.parse(iso) - Date.now();
      if (delay <= 0) {
        tick((x) => x + 1);
        return;
      }
      timer = setTimeout(schedule, Math.min(delay, 2147483647));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [iso]);
  return !!iso && Date.parse(iso) <= Date.now();
}
function LotActions({
  role,
  lot,
  expired,
}: {
  role: Workspace;
  lot: Food;
  expired: boolean;
}) {
  const navigate = useNavigate();
  const [key] = useState(() => crypto.randomUUID());
  const available = lot.status === 'AVAILABLE' && !expired;
  const withdraw = (available || lot.status === 'RESERVED') && !expired;
  if (role === 'donor')
    return (
      <div className="food-actions">
        {available && (
          <Link
            className="fg-button fg-button--primary"
            to={'/donor/donations/' + lot.id + '/edit'}
          >
            Edit donation
          </Link>
        )}
        {withdraw && (
          <Action
            title="Cancel donation"
            description={
              'Withdraw ' +
              lot.description +
              ' (' +
              amount(lot.quantity, lot.unit) +
              ') and release any reservation?'
            }
            reason
            perform={(reason) => foodApi.cancel(lot.id, reason)}
          />
        )}
      </div>
    );
  return available ? (
    <Action
      title="Request full lot"
      description={
        'Reserve all ' +
        amount(lot.quantity, lot.unit) +
        ' of ' +
        lot.description +
        '? An eligible request is accepted immediately.'
      }
      perform={async () => {
        const result = await foodApi.reserve(lot.id, key);
        notifySuccess(`accepted:${result.requestId}`, 'Donation accepted successfully');
        navigate('/orphanage/requests/' + result.requestId);
      }}
    />
  ) : null;
}
export function DonationDetails({ role }: { role: Workspace }) {
  const id = useParams().id!;
  const online = useConnection();
  const q = useQuery({
    queryKey: foodKeys.detail(role, id),
    queryFn: () => foodApi.detail(id),
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const expired = useDeadline(q.data?.useBy);
  const from = useLocation().state?.listSearch ?? '';
  const back =
    role === 'donor' ? '/donor/donations' : '/orphanage/nearby' + from;
  if (q.isError)
    return (
      <>
        <Failure error={q.error} retry={q.refetch} />
        <Link to={back}>Return to donations</Link>
      </>
    );
  if (!q.data) return <Skeleton label="Loading donation" />;
  const lot = q.data,
    showLocation =
      lot.pickupPoint &&
      lot.pickupAddress &&
      (role === 'donor' ||
        (online &&
          (lot.status === 'IN_DELIVERY' ||
            (!expired && lot.status === 'RESERVED'))));
  const state =
    expired && ['AVAILABLE', 'RESERVED'].includes(lot.status)
      ? 'EXPIRED'
      : lot.status;
  return (
    <>
      <Link to={back}>
        Back to {role === 'donor' ? 'my donations' : 'nearby food'}
      </Link>
      <PageHeader eyebrow={label(lot.category)} title={lot.description} />
      <Card>
        <div className="food-row">
          <strong className="food-amount">
            {amount(lot.quantity, lot.unit)}
          </strong>
          <Badge>{label(state)}</Badge>
        </div>
        {lot.foodTags.length > 0 && <div className="food-tags" aria-label="Food tags">{lot.foodTags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div>}
        <dl className="food-facts">
          <dt>Declared use-by</dt>
          <dd>{localTime(lot.useBy)} ? <ExpiryCountdown useBy={lot.useBy} /></dd>
          <dt>Prepared</dt>
          <dd>{localTime(lot.preparedAt)}</dd>
          <dt>Allergens</dt>
          <dd>{lot.allergens.join(', ') || 'UNKNOWN'}</dd>
          <dt>Storage history</dt>
          <dd>{lot.storageHistory}</dd>
          {lot.distanceM !== undefined && (
            <>
              <dt>Approximate distance</dt>
              <dd>{lot.distanceM} m</dd>
            </>
          )}
          {showLocation && (
            <>
              <dt>Pickup address</dt>
              <dd>{lot.pickupAddress}</dd>
              <dt>Pickup coordinates</dt>
              <dd>
                {lot.pickupPoint!.lat}, {lot.pickupPoint!.lng}
              </dd>
            </>
          )}
        </dl>
        {lot.photoId && <PrivatePhoto id={lot.photoId} />}
        <ConnectionNotice ready={online} updated={q.dataUpdatedAt} />
        <LotActions key={id} role={role} lot={lot} expired={expired} />
      </Card>
      {role === 'donor' && (
        <>
          <History id={id} />
          <Requests role={role} lot={id} />
        </>
      )}
    </>
  );
}
export function RequestDetails({ role }: { role: Workspace }) {
  const id = useParams().id!;
  const q = useQuery({
    queryKey: foodKeys.request(role, id),
    queryFn: () => foodApi.request(id),
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  });
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <Skeleton label="Loading request" />;
  const r = q.data;
  const active =
    r.status === 'ACCEPTED' &&
    ['AWAITING_CLAIM', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(
      r.deliveryStatus,
    );
  return (
    <>
      <Link to={'/' + role + '/requests'}>Back to requests</Link>
      <PageHeader
        eyebrow={label(role) + ' workspace'}
        title="Request details"
      />
      <Card>
        <div className="food-row">
          <h2>{active ? 'Allocated full lot' : 'Food request'}</h2>
          <Badge>{label(r.status)}</Badge>
        </div>
        <dl className="food-facts">
          <dt>Current lot quantity</dt>
          <dd>{amount(r.quantity, r.unit)}</dd>
          <dt>Requested</dt>
          <dd>{localTime(r.createdAt)}</dd>
          <dt>Allocation outcome</dt>
          <dd>{label(r.deliveryStatus)}</dd>
        </dl>
        <Link to={'/' + role + '/deliveries/' + r.deliveryId}>View delivery</Link>
        {(role === 'donor' || active) && (
          <Link to={'/' + role + '/donations/' + r.donationId}>
            View donation
          </Link>
        )}
        {role === 'orphanage' &&
          r.status === 'ACCEPTED' &&
          ['AWAITING_CLAIM', 'ASSIGNED'].includes(r.deliveryStatus) && (
            <div className="food-actions">
              <Action
                title="Cancel reservation"
                reason
                description={
                  'Release the reservation for ' +
                  amount(r.quantity, r.unit) +
                  ' before pickup?'
                }
                perform={(reason) => foodApi.release(r.deliveryId, reason)}
              />
            </div>
          )}
      </Card>
    </>
  );
}
