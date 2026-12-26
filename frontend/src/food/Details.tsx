import { StatusBadge } from '../components/ui/StatusBadge';
import { ArrowLeft, Utensils, Clock3, Info } from 'lucide-react';
import { deliveryApi, keys as deliveryKeys } from '../volunteer/api';
import { FoodDetails } from './FoodDisplay';
import { useEffect, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import axios from 'axios';
import {
  Button,
  Card,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog, DeliverySubmitLabel, notifySuccess } from '../components/ui/feedback';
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

export function Action({
  title,
  description,
  reason = false,
  perform,
  done,
  disabled = false,
  food,
}: {
  food?: Food;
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
        variant={reason ? 'danger' : 'primary'}
        disabled={disabled || !online || mutation.isPending}
        onClick={() => {
          mutation.reset();
          setOpen(true);
        }}
      >
        {title}
      </Button>
      <Dialog icon={food ? <Utensils size={24} aria-hidden="true" /> : undefined} delivery={!!food} busy={mutation.isPending}
        open={open}
        title={title}
        onClose={() => {
          if (!mutation.isPending) setOpen(false);
        }}
      >
        {food ? <div className="food-request-content"><section className="food-request-summary" aria-label="Food details"><div className="food-request-summary__photo">{food.photoId ? <PrivatePhoto id={food.photoId} width={640} /> : <Utensils size={28} aria-hidden="true" />}</div><div className="food-request-summary__copy"><h3>{food.description || label(food.category)}</h3><p>{amount(food.quantity, food.unit)}</p>{!!food.foodTags?.length && <p>{food.foodTags.join(', ')}</p>}</div><div className="food-request-summary__deadline"><Clock3 size={18} aria-hidden="true" /><div><span>Donor-declared use-by</span><time dateTime={food.useBy}>{localTime(food.useBy)}</time></div></div></section><p className="food-request-info"><Info size={18} aria-hidden="true" /><span>Eligible requests are accepted immediately.</span></p></div> : <p>{description}</p>}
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
        <div className={food ? "fg-delivery-dialog-actions" : undefined}>{food && <Button variant="secondary" disabled={mutation.isPending} onClick={() => setOpen(false)}>Cancel</Button>}<Button
          variant={reason ? 'danger' : 'primary'}
          disabled={
            disabled || !online || mutation.isPending || (reason && !why.trim())
          }
          onClick={() => { if (!mutation.isPending) mutation.mutate(); }}
        >
          <DeliverySubmitLabel pending={mutation.isPending} pendingText="Submitting…">{food ? "Confirm request" : "Confirm " + title.toLowerCase()}</DeliverySubmitLabel>
        </Button></div>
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
                    {e.fromState ? label(e.fromState) + ' \u2192 ' : ''}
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
      food={lot}
      title="Request food"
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
    refetchInterval: 10000,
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
  if (role === 'orphanage' && lot.availability) {
    const reserved = lot.availability === 'ALREADY_RESERVED';
    const heading = reserved ? 'Donation Already Reserved!' : lot.availability === 'EXPIRED' ? 'Donation Expired' : lot.availability === 'CANCELLED' ? 'Donation Cancelled' : 'Donation Unavailable';
    return <><Link to={back}>Back to nearby food</Link><h2>Selected donation</h2><p>From your notification</p><FoodDetails food={lot} unavailable>
      <h2>{heading}</h2><p>{reserved ? 'Another organization has reserved this donation. Explore other available food donations nearby.' : 'This donation is no longer available. Explore other available food donations nearby.'}</p>
      <Button disabled>{reserved ? 'Reserved' : 'Unavailable'}</Button>{' '}<Link className="fg-button fg-button--primary" to={back} state={{ discover: true }} onClick={() => void refreshFood()}>Find Another Donation</Link>
    </FoodDetails></>;
  }
  return (
    <>
      <Link to={back} className={role === 'donor' ? 'delivery-back-link' : undefined}>
        {role === 'donor' && <ArrowLeft size={16} aria-hidden="true" />}
        Back to {role === 'donor' ? 'my donations' : 'nearby food'}
      </Link>
      <FoodDetails food={{ ...lot, pickupAddress: showLocation ? lot.pickupAddress : undefined }}>
        <ConnectionNotice ready={online} updated={q.dataUpdatedAt} />
        <LotActions key={id} role={role} lot={lot} expired={expired} />
      </FoodDetails>
      {role === 'donor' && (
        <>
          <History id={id} />
          <section className="food-incoming-requests" aria-label="Incoming food requests">
            <Requests role={role} lot={id} />
          </section>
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
  const delivery = useQuery({ queryKey: deliveryKeys.detail(q.data?.deliveryId ?? ''), queryFn: () => deliveryApi.detail(q.data!.deliveryId), enabled: !!q.data?.deliveryId, refetchInterval: 15000 });
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <Skeleton label="Loading request" />;
  const r = q.data;
  const active =
    r.status === 'ACCEPTED' &&
    ['AWAITING_CLAIM', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(
      r.deliveryStatus,
    );
  return (
    <div className="food-request-details">
      <Link to={'/' + role + '/requests'}>Back to requests</Link>
      <PageHeader
        eyebrow={label(role) + ' workspace'}
        title="Request details"
      />
      {delivery.isPending ? <Skeleton label="Loading allocated food" /> : delivery.isError ? <Failure error={delivery.error} retry={delivery.refetch} /> : <FoodDetails food={delivery.data} />}
      <Card>
        <div className="food-row">
          <h2>{active ? 'Reserved food' : 'Food request'}</h2>
          <StatusBadge status={r.status} />
        </div>
        <dl className="food-facts">
          <dt>Food quantity</dt>
          <dd>{amount(r.quantity, r.unit)}</dd>
          <dt>Requested</dt>
          <dd>{localTime(r.createdAt)}</dd>
          <dt>Request acceptance</dt>
          <dd><StatusBadge status={r.status} /></dd>
          <dt>Delivery assignment</dt>
          <dd><StatusBadge status={delivery.data?.status ?? r.deliveryStatus} /></dd>
        </dl>
        <div className="food-actions"><Link className="fg-button fg-button--primary" to={'/' + role + '/deliveries/' + r.deliveryId}>View delivery</Link>
        {(role === 'donor' || active) && (
          <Link className="fg-button fg-button--secondary" to={'/' + role + '/donations/' + r.donationId}>
            View donation
          </Link>
        )}
        </div>
        {role === 'orphanage' &&
          r.status === 'ACCEPTED' &&
          ['AWAITING_CLAIM', 'ASSIGNED'].includes(delivery.data?.status ?? r.deliveryStatus) && !delivery.isError && (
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
    </div>
  );
}
