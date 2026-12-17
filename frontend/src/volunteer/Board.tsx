import { StatusBadge } from '../components/ui/StatusBadge';
import { FoodCard, FoodDetails } from '../food/FoodDisplay';
import { DashboardDeliveryTracking } from '../deliveries/DeliverySummary';
import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, PackageCheck, Radio, Truck } from 'lucide-react';
import axios from 'axios';
import { authApi, apiError } from '../auth/api';
import { queryClient } from '../lib/query-client';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog, notifySuccess } from '../components/ui/feedback';
import { amount, label, localTime } from '../food/api';
import { Failure, More, usePages, useConnection } from '../food/shared';
import { DashboardPanel, StatCard, WelcomeBanner } from '../dashboard/Widgets';
import { DeliveryActivityChart } from '../dashboard/Charts';
import { allDeliveries } from '../dashboard/data';
import {
  completedCount,
  deliveryApi,
  keys,
  refreshDeliveries,
  terminal,
  type Job,
} from './api';

const active = { view: 'active' } as const;
const nearby = { view: 'nearby' } as const;
const history = { view: 'history' } as const;
export function useActive() {
  return useQuery({
    queryKey: keys.list(active),
    queryFn: () => deliveryApi.list(active),
    refetchInterval: 15000,
  });
}
export function useDelivery(id: string) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: () => deliveryApi.detail(id),
    enabled: !!id,
    refetchInterval: 10000,
  });
}
export function Availability({ compact = false }: { compact?: boolean }) {
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
  });
  const change = useMutation({
    mutationFn: deliveryApi.availability,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['private', 'profile'] }),
        refreshDeliveries(),
      ]);
    },
  });
  return (
    <Card className={`fg-availability volunteer-availability ${compact ? 'volunteer-availability--compact' : ''}`} id="availability">
      <div>
        <h2>Volunteer availability</h2>
        <p>Nearby jobs use your registered service point.</p>
        <Link to="/account/profile/edit">Edit service location</Link>
      </div>
      {profile.isPending ? (
        <Skeleton label="Loading availability" />
      ) : profile.isError ? (
        <Failure error={profile.error} retry={profile.refetch} />
      ) : (
        <button
          type="button"
          role="switch"
          aria-label="Available for deliveries"
          aria-checked={!!profile.data.available}
          className="volunteer-availability-switch"
          disabled={change.isPending || !navigator.onLine}
          onClick={() => change.mutate(!profile.data.available)}
        >
          <span className="volunteer-switch-track" aria-hidden="true"><span /></span>
          <span>{profile.data.available ? 'Online' : 'Offline'}</span>
          {change.isPending && <span className="sr-only">Updating availability</span>}
        </button>
      )}
      {change.isError && <Failure error={change.error} />}
    </Card>
  );
}
function JobCard({ job, children }: { job: Job; children?: React.ReactNode }) {
  return <FoodCard food={job}>{children}</FoodCard>;
}
export function VolunteerDashboard() {
  const tasks = useQuery({
    queryKey: keys.list(nearby),
    queryFn: () => deliveryApi.list(nearby),
  });
  const current = useActive();
  const delivery = useDelivery(current.data?.data[0]?.id ?? '');
  const recent = useQuery({
    queryKey: keys.list(history),
    queryFn: () => deliveryApi.list(history),
  });
  const fullHistory = useQuery({ queryKey: [...keys.root, 'dashboard-all-history'], queryFn: () => allDeliveries('history') });
  const completed = useQuery({
    queryKey: [...keys.root, 'completed-count'],
    queryFn: completedCount,
  });
  const failures = [
    tasks,
    current,
    recent,
    completed,
    ...(current.data?.data.length ? [delivery] : []),
  ];
  return (
    <div className="fg-dashboard-page">
      <WelcomeBanner role="VOLUNTEER" action={{
        label: current.data?.data.length ? 'Continue Delivery' : 'Find Delivery Tasks',
        to: current.data?.data.length ? '/volunteer/delivery' : '/volunteer/tasks',
      }} />
      <div className="fg-metric-grid">
        <StatCard
          to="/volunteer/tasks"
          label="Nearby tasks"
          icon={Box}
          value={tasks.isError ? 'Unavailable' :
            tasks.data
              ? tasks.data.nextCursor
                ? tasks.data.data.length + '+'
                : String(tasks.data.data.length)
              : undefined
          }
          detail="Claimable at your service point"
        />
        <StatCard
          tone="lime"
          to="/volunteer/delivery"
          label="Active delivery"
          icon={Truck}
          value={current.isError ? 'Unavailable' : current.data ? String(current.data.data.length) : undefined}
          detail={
            current.data?.data[0]
              ? label(current.data.data[0].status)
              : 'Current assignments'
          }
        />
        <StatCard
          tone="orange"
          to="/volunteer/history?status=DELIVERED"
          label="Completed deliveries"
          icon={PackageCheck}
          value={completed.isError ? 'Unavailable' : completed.data?.toString()}
          detail="Confirmed by the recipient"
        />
        <StatCard
          tone="rose"
          to="/volunteer/monitoring"
          label="Assigned device"
          icon={Radio}
          value={delivery.isError ? 'Unavailable' : delivery.data?.assignment?.code}
          detail={
            delivery.data?.assignment
              ? 'Paired'
              : current.data
                ? 'None paired'
                : 'Unavailable'
          }
        />
      </div>
      <Availability />
      {failures.map(
        (q, i) =>
          q.isError && <Failure key={i} error={q.error} retry={q.refetch} />,
      )}
      <div className="fg-dashboard-grid fg-tracking-row">
        <div className="fg-span-7"><DashboardPanel title="Nearby food requests" icon={Box} subtitle="Available tasks near your service point" to="/volunteer/tasks" linkLabel="Find tasks">
          {tasks.isPending ? <Skeleton label="Loading tasks" /> : tasks.isError ? <Failure error={tasks.error} retry={tasks.refetch} /> : tasks.data.data.length ? <div className="food-grid">{tasks.data.data.slice(0, 4).map(job => <FoodCard key={job.id} food={job} href={'/volunteer/tasks?taskId=' + encodeURIComponent(job.id)} />)}</div> : <EmptyState title="No claimable tasks nearby" description="New opportunities will appear when food is reserved near your service point." />}
        </DashboardPanel></div>
        <div className="fg-span-5"><DashboardPanel title="Delivery tracking" icon={Truck}>
          <DashboardDeliveryTracking role="volunteer" />
        </DashboardPanel></div>
        <div className="fg-span-5"><DashboardPanel title="Assigned IoT device" to="/volunteer/monitoring" linkLabel="View device">
          {delivery.isPending && current.data?.data.length ? <Skeleton label="Loading device" /> : delivery.isError ? <Failure error={delivery.error} retry={delivery.refetch} /> : delivery.data?.iotRequired === false ? <p role="status">IoT monitoring unavailable. Manual food safety verification required. Supervised demonstration/testing only.</p> : delivery.data?.assignment ? <div className="fg-device-summary"><Radio size={28} /><strong>{delivery.data.assignment.code ?? 'Assigned device'}</strong><span>Assigned {localTime(delivery.data.assignment.startAt)}</span><small>{delivery.data.assignment.mode === 'SIMULATED' ? 'Simulated device' : 'Physical device'} · {delivery.data.assignment.enabled ? 'Enabled' : 'Disabled'}</small></div> : <EmptyState title="No device assigned" description="A device can be paired during an eligible active delivery." />}
        </DashboardPanel></div>
        <div className="fg-span-7"><DashboardPanel title="Pickup and delivery overview">
          {fullHistory.isPending ? <Skeleton label="Loading delivery chart" /> : fullHistory.isError ? <Failure error={fullHistory.error} retry={fullHistory.refetch} /> : <DeliveryActivityChart data={Array.from(new Set(fullHistory.data.map((job) => new Date(job.createdAt).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })))).slice(-6).map((name) => { const rows = fullHistory.data.filter((job) => new Date(job.createdAt).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) === name); return { name, pickups: rows.filter((job) => ['DELIVERED', 'REJECTED'].includes(job.status)).length, deliveries: rows.filter((job) => job.status === 'DELIVERED').length }; })} />}
        </DashboardPanel></div>
        <div className="fg-span-12"><DashboardPanel title="Recent activity" to="/volunteer/history">
          {recent.isPending ? <Skeleton label="Loading recent activity" /> : recent.isError ? <Failure error={recent.error} retry={recent.refetch} /> : recent.data.data.length ? <div className="food-grid">{recent.data.data.slice(0, 5).map(job => <FoodCard key={job.id} food={job} href={`/volunteer/history/${job.id}`} />)}</div> : <EmptyState title="No recent activity" description="Delivery outcomes will appear here." />}
        </DashboardPanel></div>
      </div>
    </div>
  );
}
type ClaimTask = Pick<Job, 'id' | 'quantity' | 'unit' | 'useBy' | 'description'> & { category?: Job['category'] };
export function Tasks() {
  const navigate = useNavigate();
  const connected = useConnection();
  const [radius, setRadius] = useState<number>();
  const [search] = useSearchParams();
  const selectedId = search.get('taskId') ?? '';
  const selectedTask = useDelivery(selectedId);
  const current = useActive();
  const busy = current.data?.data[0];
  const [focused, setFocused] = useState<ClaimTask>();
  const [message, setMessage] = useState('');
  const filters = { ...nearby, radiusM: radius };
  const q = usePages([...keys.list(filters), 'pages'], cursor => deliveryApi.list(filters, cursor));
  const detail = useDelivery(focused?.id ?? '');
  const key = useRef('');
  const claim = useMutation({
    mutationFn: (id: string) => deliveryApi.command(id, 'claim', key.current),
    onSuccess: async (_result, id) => {
      notifySuccess(`claim:${id}`, 'Delivery accepted successfully');
      await refreshDeliveries();
      navigate('/volunteer/delivery?id=' + encodeURIComponent(id));
    },
    onError: async error => {
      setMessage(apiError(error).message);
      if (axios.isAxiosError(error) && [403, 404, 409].includes(error.response?.status ?? 0)) {
        setFocused(undefined);
        await refreshDeliveries();
      }
    },
  });
  const review = (task: ClaimTask) => {
    setMessage(''); claim.reset(); key.current = crypto.randomUUID(); setFocused(task);
  };
  const jobs = q.data?.pages.flatMap(page => page.data);
  const otherJobs = jobs?.filter(job => job.id !== selectedId);
  const selected = selectedTask.data;
  const selectedClaimable = selected?.permittedActions.includes('claim') && selected.status === 'AWAITING_CLAIM' && Date.parse(selected.useBy) > Date.now() && !busy;
  return <div className="volunteer-tasks-page">
    <PageHeader title="Available tasks" description="Choose a nearby food pickup and help deliver it safely." />
    <div className="volunteer-task-toolbar">
      <Availability compact />
      <Card className="volunteer-task-search">
        <form onSubmit={event => { event.preventDefault(); const value = new FormData(event.currentTarget).get('radius'); setRadius(value ? Number(value) : undefined); }}>
          <label>Search radius (metres)<input name="radius" type="number" min="1" step="1" placeholder="Server default" /></label>
          <Button type="submit" variant="secondary">Apply radius</Button>
        </form>
      </Card>
    </div>
    {busy && busy.id !== selectedId && <Card className="volunteer-task-notice">
      <div><StatusBadge status={busy.status} /><h2>{busy.status === 'HOLD' ? 'Your current delivery needs safety review' : 'You have a current delivery'}</h2><p>{busy.status === 'HOLD' ? 'This assignment must be reviewed before you can accept another task.' : 'Complete or safely close your current assignment before accepting another task.'}</p></div>
      <Link className="fg-button fg-button--secondary" to={'/volunteer/delivery?id=' + encodeURIComponent(busy.id)}>View current delivery</Link>
    </Card>}
    {message && <p className="volunteer-task-message" role="alert">{message}</p>}
    {selectedId && <section className="volunteer-task-selected" aria-label="Selected task">
      <div className="volunteer-task-section-heading"><div><h2>Selected task</h2><span>From your notification</span></div>{selectedClaimable && selected && <Button disabled={!connected || claim.isPending} onClick={() => review(selected)}>Review and claim</Button>}</div>
      {selectedTask.isPending ? <Skeleton label="Loading selected task" /> : selectedTask.isError ? busy ? <Card><p>This task is not available to your account. Your current assignment is shown above.</p></Card> : <Failure error={selectedTask.error} retry={selectedTask.refetch} /> : selected && <FoodDetails food={selected}>
        {selectedClaimable ? <p>Pickup and delivery addresses are shared after you accept.</p> : selected.status !== 'AWAITING_CLAIM' ? <><p>{selected.status === 'HOLD' ? 'This delivery is on hold and requires safety review. Open it to see the recorded reason.' : busy?.id === selected.id ? 'This is your current delivery. Open it to continue.' : 'This task is no longer awaiting claim.'}</p><Link className="fg-button fg-button--secondary" to={terminal.some(state => state === selected.status) ? '/volunteer/history/' + selected.id : '/volunteer/delivery?id=' + encodeURIComponent(selected.id)}>View delivery</Link></> : <p>This task is not currently claimable. Check your availability and the declared use-by time.</p>}
      </FoodDetails>}
    </section>}
    <section aria-label="Nearby tasks">
      <div className="volunteer-task-section-heading"><h2>{selectedId ? 'More nearby tasks' : 'Nearby tasks'}</h2>{otherJobs && <span>{otherJobs.length} shown</span>}</div>
      {q.isPending ? <Skeleton label="Loading nearby tasks" /> : q.isError ? <Failure error={q.error} retry={q.refetch} /> : otherJobs?.length ? <div className="volunteer-grid volunteer-task-grid">{otherJobs.map(job => <JobCard key={job.id} job={job}>
        <p>Addresses are shared after assignment.</p>
        <Button disabled={!!busy || !connected || claim.isPending} onClick={() => review(job)}>Review and claim</Button>
      </JobCard>)}</div> : <EmptyState title={selectedId && selectedClaimable ? 'No other tasks nearby' : 'No claimable tasks nearby'} description={busy ? 'Your existing assignment must be safely resolved first.' : 'New tasks appear when nearby food is reserved. Keep your service area and availability up to date.'} />}
      <More more={q.hasNextPage} busy={q.isFetchingNextPage} next={() => void q.fetchNextPage()} />
    </section>
    <Dialog open={!!focused} title="Claim delivery" onClose={() => setFocused(undefined)}>
      {focused && <>
        <p>Collect <strong>{focused.description || (focused.category ? label(focused.category) : 'Food donation')}</strong> ({amount(focused.quantity, focused.unit)}) before {localTime(focused.useBy)}?</p>
        {detail.isPending && <Skeleton label="Checking task eligibility" />}
        {detail.isError && <Failure error={detail.error} />}
        {claim.isError && <Failure error={claim.error} />}
        {!connected && <p role="status">Reconnect before confirming this task.</p>}
        <Button disabled={claim.isPending || !!busy || !connected || !detail.data?.permittedActions.includes('claim') || detail.isError || Date.parse(detail.data?.useBy ?? '') <= Date.now()} onClick={() => claim.mutate(focused.id)}>{claim.isPending ? 'Claiming...' : 'Confirm claim'}</Button>
      </>}
    </Dialog>
  </div>;
}
export function History() {
  const [search] = useSearchParams();
  const [status, setStatus] = useState<(typeof terminal)[number] | undefined>(() => terminal.find(value => value === search.get('status')));
  const review = search.get("view") === "review";
  const filters = review ? { view: "review" as const } : { ...history, status };
  const q = usePages([...keys.list(filters), 'pages'], (cursor) =>
    deliveryApi.list(filters, cursor),
  );
  const rows = q.data?.pages.flatMap((p) => p.data);
  return (
    <>
      <PageHeader
        title={review ? "Delivery review" : "Delivery history"}
        description={review ? "Held and overdue assignments remain blocked until safely resolved." : "Review completed, rejected, and cancelled assignments."}
      />
      {!review && (<Card>
        <label>
          Delivery status{' '}
          <select
            value={status ?? ''}
            onChange={(e) =>
              setStatus(terminal.find((s) => s === e.target.value))
            }
          >
            <option value="">All outcomes</option>
            {terminal.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
      </Card>)}
      {q.isPending && <Skeleton label="Loading delivery history" />}
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      {!q.isError && rows?.length === 0 && (
        <EmptyState title="No deliveries match this filter" />
      )}
      <div className="volunteer-grid">
        {rows?.map((j) => (
          <JobCard key={j.id} job={j}>
            <HistoryDetail job={j} review={review} />
          </JobCard>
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
function HistoryDetail({ job, review = false }: { job: Job; review?: boolean }) {
  const q = useQuery({
    queryKey: keys.detail(job.id),
    queryFn: () => deliveryApi.detail(job.id),
  });
  return (
    <>
      <p>Pickup {q.data?.pickupAt ? localTime(q.data.pickupAt) : '—'}</p>
      <p>
        Completion {q.data?.completedAt ? localTime(q.data.completedAt) : '—'}
      </p>
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      <Link
        to={review ? '/volunteer/delivery?id=' + encodeURIComponent(job.id) : '/volunteer/history/' + job.id}
        state={{ category: job.category }}
      >
        View delivery
      </Link>
    </>
  );
}
