import { StatusBadge } from '../components/ui/StatusBadge';
import { FoodCard, FoodDetails } from '../food/FoodDisplay';
import { DashboardDeliveryTracking } from '../deliveries/DeliverySummary';
import { InlineSelect } from '../food/DonationForm';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, MapPin, PackageCheck, Radar, Radio, Truck } from 'lucide-react';
import axios from 'axios';
import { authApi, apiError } from '../auth/api';
import { queryClient, usableData } from '../lib/query-client';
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
import { dashboardSummaryKey } from '../dashboard/data';
import {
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
  const profileData = usableData(profile);
  return (
    <Card className={`fg-availability volunteer-availability ${compact ? 'volunteer-availability--compact' : ''}`} id="availability">
      <div>
        <h2>Volunteer availability</h2>
        <p>Nearby jobs use your registered service point.</p>
        <Link to="/account/profile/edit">Edit service location</Link>
      </div>
      {profile.isPending ? (
        <Skeleton label="Loading availability" />
      ) : !profileData ? (
        <Failure error={profile.error} retry={profile.refetch} />
      ) : (
        <button
          type="button"
          role="switch"
          aria-label="Available for deliveries"
          aria-checked={!!profileData.available}
          className="volunteer-availability-switch"
          disabled={change.isPending || !navigator.onLine}
          onClick={() => change.mutate(!profileData.available)}
        >
          <span className="volunteer-switch-track" aria-hidden="true"><span /></span>
          <span>{profileData.available ? 'Online' : 'Offline'}</span>
          {change.isPending && <span className="sr-only">Updating availability</span>}
        </button>
      )}
      {change.isError && <Failure error={change.error} />}
      {profile.isError && profileData && <Failure error={profile.error} retry={profile.refetch} />}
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
  const currentData = usableData(current);
  const delivery = useDelivery(currentData?.data[0]?.id ?? '');
  const recent = useQuery({
    queryKey: keys.list(history),
    queryFn: () => deliveryApi.list(history),
  });
  const completed = useQuery({
    queryKey: dashboardSummaryKey,
    queryFn: deliveryApi.summary,
  });
  const tasksData = usableData(tasks);
  const recentData = usableData(recent);
  const completedData = usableData(completed);
  const deliveryData = usableData(delivery);
  const failures = [
    tasks,
    current,
    recent,
    completed,
    ...(currentData?.data.length ? [delivery] : []),
  ];
  return (
    <div className="fg-dashboard-page">
      <WelcomeBanner role="VOLUNTEER" action={{
        label: currentData?.data.length ? 'Continue Delivery' : 'Find Delivery Tasks',
        to: currentData?.data.length ? '/volunteer/delivery' : '/volunteer/tasks',
      }} />
      <div className="fg-metric-grid">
        <StatCard
          to="/volunteer/tasks"
          label="Nearby tasks"
          icon={Box}
          value={tasksData ? tasksData.nextCursor ? tasksData.data.length + '+' : String(tasksData.data.length) : undefined}
          error={tasks.isError && !tasksData}
          detail="Claimable at your service point"
        />
        <StatCard
          tone="lime"
          to="/volunteer/delivery"
          label="Active delivery"
          icon={Truck}
          value={currentData ? String(currentData.data.length) : undefined}
          error={current.isError && !currentData}
          detail={
            currentData?.data[0]
              ? label(currentData.data[0].status)
              : 'Current assignments'
          }
        />
        <StatCard
          tone="orange"
          to="/volunteer/history?status=DELIVERED"
          label="Completed deliveries"
          icon={PackageCheck}
          value={completedData?.completed.toString()}
          error={completed.isError && !completedData}
          detail="Confirmed by the recipient"
        />
        <StatCard
          tone="rose"
          to="/volunteer/monitoring"
          label="Assigned device"
          icon={Radio}
          value={deliveryData?.assignment?.code}
          error={delivery.isError && !deliveryData}
          detail={
            deliveryData?.assignment
              ? 'Paired'
              : delivery.isError && !deliveryData
                ? 'Unavailable'
              : currentData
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
      <div className="volunteer-dashboard-panels">
        <div className="volunteer-dashboard-column">
        <div className="volunteer-dashboard-nearby"><DashboardPanel title="Nearby food requests" icon={Box} subtitle="Available tasks near your service point" to="/volunteer/tasks" linkLabel="Find tasks">
          {tasks.isPending ? <Skeleton label="Loading tasks" /> : !tasksData ? <Failure error={tasks.error} retry={tasks.refetch} /> : tasksData.data.length ? <div className="food-grid">{tasksData.data.slice(0, 4).map(job => <FoodCard key={job.id} food={job} href={'/volunteer/tasks?taskId=' + encodeURIComponent(job.id)} />)}</div> : <EmptyState title="No claimable tasks nearby" description="New opportunities will appear when food is reserved near your service point." />}
        </DashboardPanel></div>
        <div className="volunteer-dashboard-device"><DashboardPanel title="Assigned IoT device" to="/volunteer/monitoring" linkLabel="View device">
          {delivery.isPending && currentData?.data.length ? <Skeleton label="Loading device" /> : delivery.isError && !deliveryData ? <Failure error={delivery.error} retry={delivery.refetch} /> : deliveryData?.assignment ? <div className="fg-device-summary"><Radio size={28} /><strong>{deliveryData.assignment.code ?? 'Assigned device'}</strong><span>Assigned {localTime(deliveryData.assignment.startAt)}</span><small>{deliveryData.assignment.mode === 'SIMULATED' ? 'Simulated device' : 'Physical device'} · {deliveryData.assignment.enabled ? 'Enabled' : 'Disabled'}</small></div> : <EmptyState title="Manual verification" description="A device can be paired during an eligible active delivery." />}
        </DashboardPanel></div>
        <div className="volunteer-dashboard-recent"><DashboardPanel title="Recent activity" to="/volunteer/history">
          {recent.isPending ? <Skeleton label="Loading recent activity" /> : !recentData ? <Failure error={recent.error} retry={recent.refetch} /> : recentData.data.length ? <ul className="volunteer-recent-list">{recentData.data.slice(0, 5).map(job => <li key={job.id}><div><Link to={`/volunteer/history/${job.id}`}>{job.description || label(job.category)}</Link><span>{amount(job.quantity, job.unit)} · {label(job.category)}</span></div><StatusBadge status={job.status} /><Link className="volunteer-recent-action" to={`/volunteer/history/${job.id}`}>View details<span className="sr-only"> for {job.description || label(job.category)}</span></Link></li>)}</ul> : <EmptyState title="No recent activity" description="Delivery outcomes will appear here." />}
        </DashboardPanel></div>
        </div>
        <div className="volunteer-dashboard-column">
        <div className="volunteer-dashboard-delivery"><DashboardPanel title="Delivery tracking" icon={Truck}>
          <DashboardDeliveryTracking role="volunteer" />
        </DashboardPanel></div>
        <div className="volunteer-dashboard-chart"><DashboardPanel title="Pickup and delivery overview">
          {completed.isPending ? <Skeleton label="Loading delivery chart" /> : !completedData ? <Failure error={completed.error} retry={completed.refetch} /> : <DeliveryActivityChart data={completedData.activity} />}
        </DashboardPanel></div>
        </div>
      </div>
    </div>
  );
}
type ClaimTask = Pick<Job, 'id' | 'quantity' | 'unit' | 'useBy' | 'description'> & { category?: Job['category'] };
export function Tasks() {
  const navigate = useNavigate();
  const connected = useConnection();
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile });
  const available = profile.data?.available === true;
  const [started, setStarted] = useState(false);
  const [searchingAgain, setSearchingAgain] = useState(false);
  const [initialAnimation, setInitialAnimation] = useState(false);
  useEffect(() => {
    if (!started) return;
    setInitialAnimation(true);
    const timer = window.setTimeout(() => setInitialAnimation(false), 700);
    return () => window.clearTimeout(timer);
  }, [started]);
  useEffect(() => {
    if (profile.data?.available === false) setStarted(false);
  }, [profile.data?.available]);
  const [searchStatus, setSearchStatus] = useState('');
  const [search] = useSearchParams();
  const selectedId = search.get('taskId') ?? '';
  const selectedTask = useDelivery(selectedId);
  const current = useActive();
  const busy = current.data?.data[0];
  const [focused, setFocused] = useState<ClaimTask>();
  const [message, setMessage] = useState('');
  const q = useQuery({
    queryKey: [...keys.list(nearby), 'discovery'],
    enabled: started && available,
    queryFn: async () => {
      const all: Job[] = [];
      let cursor: string | undefined;
      do {
        const page = await deliveryApi.list(nearby, cursor);
        all.push(...page.data);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return all;
    },
    refetchInterval: 15000,
  });
  const detail = useDelivery(focused?.id ?? '');
  const key = useRef('');
  const nearbySection = useRef<HTMLElement>(null);
  const claim = useMutation({
    mutationFn: async (id: string) => {
      if (!navigator.geolocation) throw new Error('Location is unavailable. Enable GPS before accepting a delivery.');
      await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Allow location access before accepting a delivery.')), { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }));
      return deliveryApi.command(id, 'claim', key.current);
    },
    onSuccess: async (_result, id) => {
      notifySuccess(`claim:${id}`, 'Delivery accepted successfully');
      await refreshDeliveries();
      navigate('/volunteer/delivery?id=' + encodeURIComponent(id));
    },
    onError: async error => {
      const assigned = axios.isAxiosError(error) && error.response?.data?.code === 'TASK_ALREADY_ASSIGNED';
      setMessage(assigned ? '' : error instanceof Error && !axios.isAxiosError(error) ? error.message : apiError(error).message);
      if (assigned && focused) navigate('/volunteer/tasks?taskId=' + encodeURIComponent(focused.id));
      if (axios.isAxiosError(error) && [403, 404, 409].includes(error.response?.status ?? 0)) {
        setFocused(undefined);
        await refreshDeliveries();
      }
    },
  });
  const review = (task: ClaimTask) => {
    setMessage(''); claim.reset(); key.current = crypto.randomUUID(); setFocused(task);
  };
  const otherJobs = q.data?.filter(job => job.id !== selectedId)
    .sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
  const selected = selectedTask.data;
  const selectedClaimable = !selectedTask.isError && selected?.permittedActions.includes('claim') && selected.status === 'AWAITING_CLAIM' && Date.parse(selected.useBy) > Date.now() && !busy;
  return <div className="volunteer-tasks-page">
    <PageHeader title="Available tasks" description="Choose a nearby food pickup and help deliver it safely." />
    <Availability compact />
    {busy && busy.id !== selectedId && <Card className="volunteer-task-notice">
      <div><StatusBadge status={busy.status} /><h2>{busy.status === 'HOLD' ? 'Your current delivery needs safety review' : 'You have a current delivery'}</h2><p>{busy.status === 'HOLD' ? 'This assignment must be reviewed before you can accept another task.' : 'Complete or safely close your current assignment before accepting another task.'}</p></div>
      <Link className="fg-button fg-button--secondary" to={'/volunteer/delivery?id=' + encodeURIComponent(busy.id)}>View current delivery</Link>
    </Card>}
    {message && <p className="volunteer-task-message" role="alert">{message}</p>}
    {selectedId && <section className="volunteer-task-selected" aria-label="Selected task">
      <div className="volunteer-task-section-heading"><div><h2>Selected task</h2><span>From your notification</span></div>{selectedClaimable && selected && <Button disabled={!connected || claim.isPending} onClick={() => review(selected)}>Review and claim</Button>}</div>
      {selectedTask.isPending ? <Skeleton label="Loading selected task" /> : selectedTask.isError ? busy ? <Card><p>This task is not available to your account. Your current assignment is shown above.</p></Card> : <Failure error={selectedTask.error} retry={selectedTask.refetch} /> : selected && <FoodDetails food={selected} unavailable={!!selected.availability}>
        {selected.availability ? <><h2>{selected.availability === 'ALREADY_ASSIGNED' ? 'Donation Already Assigned!' : selected.availability === 'EXPIRED' ? 'Donation Expired' : selected.availability === 'CANCELLED' ? 'Delivery Cancelled' : 'Delivery Unavailable'}</h2><p>{selected.availability === 'ALREADY_ASSIGNED' ? 'Another volunteer has accepted this delivery. Explore other available tasks nearby.' : 'This delivery is no longer available. Explore other available tasks nearby.'}</p><Button disabled>{selected.availability === 'ALREADY_ASSIGNED' ? 'Assigned' : 'Unavailable'}</Button>{' '}<Button onClick={() => { setStarted(true); navigate('/volunteer/tasks'); void refreshDeliveries(); requestAnimationFrame(() => nearbySection.current?.focus()); }}>Find Another Task</Button></> : selectedClaimable ? <p>Pickup and delivery addresses are shared after you accept.</p> : selected.status !== 'AWAITING_CLAIM' ? <><p>{selected.status === 'HOLD' ? 'This delivery is on hold and requires safety review. Open it to see the recorded reason.' : busy?.id === selected.id ? 'This is your current delivery. Open it to continue.' : 'This task is no longer awaiting claim.'}</p><Link className="fg-button fg-button--secondary" to={terminal.some(state => state === selected.status) ? '/volunteer/history/' + selected.id : '/volunteer/delivery?id=' + encodeURIComponent(selected.id)}>View delivery</Link></> : <p>This task is not currently claimable. Check your availability and the declared use-by time.</p>}
      </FoodDetails>}
    </section>}
    <section aria-label="Nearby tasks" ref={nearbySection} tabIndex={-1}>
      {profile.isPending ? <Skeleton label="Loading availability" /> : profile.isError ? <Failure error={profile.error} retry={profile.refetch} /> : !available ? <div className="nearby-intro" aria-live="polite">
        <div className="nearby-radar" aria-hidden="true"><span /><span /><span /><div><MapPin size={39} strokeWidth={1.8} /></div></div>
        <h2>Go online to find nearby tasks</h2>
        <p>Turn on your availability above to discover delivery opportunities near you.</p>
        <Button type="button" className="nearby-discover-button" disabled={!connected} onClick={() => {
          const availabilitySwitch = document.getElementById('availability')?.querySelector<HTMLButtonElement>('[role="switch"]');
          availabilitySwitch?.focus();
          availabilitySwitch?.click();
        }}>Go online</Button>
      </div> : !started || q.isPending || initialAnimation || searchingAgain ? <div className="nearby-intro" aria-live="polite">
        <div className={`nearby-radar${started ? ' is-searching' : ''}`} aria-hidden="true"><span /><span /><span /><div><MapPin size={39} strokeWidth={1.8} /></div></div>
        <h2>{started ? 'Searching nearby' : 'Find delivery tasks near you'}</h2>
        <p>{started ? 'Looking for available delivery tasks around your location.' : 'Discover available food delivery tasks around your location.'}</p>
        <Button type="button" className="nearby-discover-button" disabled={q.isFetching} onClick={() => setStarted(true)}><Radar size={18} /> {q.isFetching ? 'Searching…' : 'Discover Nearby Tasks'}</Button>
      </div> : q.isError ? <Failure error={q.error} retry={q.refetch} /> : <div className="nearby-results">
      <div className="nearby-results-heading"><div><p className="nearby-eyebrow">YOUR LOCAL COMMUNITY</p><h2>{selectedId ? 'More nearby tasks' : 'Available nearby'}</h2><p>{otherJobs?.length ?? 0} {(otherJobs?.length ?? 0) === 1 ? 'task' : 'tasks'} found</p></div><button type="button" disabled={searchingAgain} onClick={async () => {
        setSearchingAgain(true);
        setSearchStatus('Searching nearby tasks…');
        try {
          const [result] = await Promise.all([q.refetch(), new Promise<void>(resolve => window.setTimeout(resolve, 700))]);
          if (result.isError) setSearchStatus('Could not refresh nearby tasks. Please try again.');
          else {
            const count = result.data?.filter(job => job.id !== selectedId).length ?? 0;
            setSearchStatus(`Search complete. ${count} ${count === 1 ? 'task' : 'tasks'} found.`);
          }
        } finally { setSearchingAgain(false); }
      }}><Radar size={16} /> {searchingAgain ? 'Searching…' : 'Search again'}</button></div>
      <p className="nearby-search-status" role="status">{searchStatus}</p>
      {otherJobs?.length ? <div className="volunteer-grid volunteer-task-grid">{otherJobs.map(job => <JobCard key={job.id} job={job}>
        <p>Addresses are shared after assignment.</p>
        <Button disabled={!!busy || !connected || claim.isPending} onClick={() => review(job)}>Review and claim</Button>
      </JobCard>)}</div> : <EmptyState title={selectedId && selectedClaimable ? 'No other tasks nearby' : 'No claimable tasks nearby'} description={busy ? 'Your existing assignment must be safely resolved first.' : 'New tasks appear when nearby food is reserved. Keep your service area and availability up to date.'} />}</div>}
    </section>
    <Dialog delivery open={!!focused} title="Claim delivery" onClose={() => setFocused(undefined)}>
      {focused && <>
        <p>Review this delivery before accepting.</p><dl className="fg-delivery-dialog-facts"><dt>Food</dt><dd>{focused.description || (focused.category ? label(focused.category) : 'Food donation')}</dd><dt>Quantity</dt><dd>{amount(focused.quantity, focused.unit)}</dd><dt>Collect before</dt><dd>{localTime(focused.useBy)}</dd></dl>
        <p>Location access is required during this delivery so your progress can be shared with authorized participants.</p>
        {detail.isPending && <Skeleton label="Checking task eligibility" />}
        {detail.isError && <Failure error={detail.error} />}
        {claim.isError && <Failure error={claim.error} />}
        {!connected && <p role="status">Reconnect before confirming this task.</p>}
        <div className="fg-delivery-dialog-actions"><Button variant="secondary" disabled={claim.isPending} onClick={() => setFocused(undefined)}>Cancel</Button><Button disabled={claim.isPending || !!busy || !connected || !detail.data?.permittedActions.includes('claim') || detail.isError || Date.parse(detail.data?.useBy ?? '') <= Date.now()} onClick={() => claim.mutate(focused.id)}>{claim.isPending ? <><span className="fg-delivery-dialog-spinner" aria-hidden="true" />Claiming…</> : 'Claim delivery'}</Button></div>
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
        <InlineSelect required={false} label="Delivery status" value={status ?? ''} options={[{ value: '', label: 'All outcomes' }, ...terminal.map(value => ({ value, label: label(value) }))]} onChange={value => setStatus(terminal.find(s => s === value))} />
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
