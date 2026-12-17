import { ExpiryCountdown } from '../food/ExpiryCountdown';
import { DeliveryProgress } from '../deliveries/Enhancements';
import { lazy, Suspense, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Box, PackageCheck, Radio, Truck } from 'lucide-react';
import axios from 'axios';
import { authApi } from '../auth/api';
import { queryClient } from '../lib/query-client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog, notifySuccess } from '../components/ui/feedback';
import { amount, label, localTime } from '../food/api';
import { Failure, More, usePages } from '../food/shared';
import { DashboardPanel, StatCard } from '../dashboard/Widgets';
import { DeliveryActivityChart } from '../dashboard/Charts';
import { allDeliveries } from '../dashboard/data';
const MapCanvas = lazy(() => import('../food/MapCanvas'));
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
export function Availability() {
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
    <Card className="fg-availability volunteer-availability" id="availability">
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
        <label className="volunteer-check">
          <input
            type="checkbox"
            role="switch"
            checked={!!profile.data.available}
            disabled={change.isPending || !navigator.onLine}
            onChange={(e) => change.mutate(e.target.checked)}
          />{' '}
          Available for deliveries
        </label>
      )}
      {change.isError && <Failure error={change.error} />}
    </Card>
  );
}
function JobCard({ job, children }: { job: Job; children?: React.ReactNode }) {
  return (
    <Card className="volunteer-job">
      <Badge>{label(job.status)}</Badge>
      <h2>{label(job.category)} food</h2>
      <p>{amount(job.quantity, job.unit)}</p>
      {job.distanceM !== null && (
        <p>About {job.distanceM.toLocaleString()} m from your service point</p>
      )}
      <p>
        <strong>Use by</strong>{' '}
        <time dateTime={job.useBy}>{localTime(job.useBy)} ? <ExpiryCountdown useBy={job.useBy} /></time>
      </p>
      {children}
    </Card>
  );
}
export function VolunteerDashboard() {
  const [position, setPosition] = useState<{ lat: number; lng: number }>();
  const [locationStatus, setLocationStatus] = useState('');
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile });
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
      <section className="volunteer-home-map" aria-label="Your delivery area">
        <div className="volunteer-home-map-heading"><h1>Delivery area</h1><p>Nearby tasks are matched to your saved service point.</p></div>
        {profile.isPending ? <Skeleton label="Loading service location" /> : profile.isError ? <Failure error={profile.error} retry={profile.refetch} /> : <div className="volunteer-home-map-canvas"><Suspense fallback={<Skeleton label="Loading map" />}><MapCanvas point={position ?? profile.data.servicePoint} /></Suspense></div>}
        <button type="button" className="secondary-button" onClick={() => {
          if (!navigator.geolocation) { setLocationStatus('Location is unavailable in this browser.'); return; }
          setLocationStatus('Finding your location…');
          navigator.geolocation.getCurrentPosition(result => {
            setPosition({ lat: result.coords.latitude, lng: result.coords.longitude });
            setLocationStatus('Showing your current location. Matching still uses your saved service point.');
          }, error => setLocationStatus(error.code === 1 ? 'Location permission denied.' : 'Location unavailable. Please try again.'), { timeout: 12000, maximumAge: 0 });
        }}>Show my current location</button>
        {locationStatus && <p role="status">{locationStatus}</p>}
        <Availability />
        <Link className="fg-button fg-button--primary volunteer-home-action" to={current.data?.data.length ? '/volunteer/delivery' : '/volunteer/tasks'}>{current.data?.data.length ? 'Continue active delivery' : 'Find nearby tasks'}</Link>
      </section>
      <div className="fg-metric-grid">
        <StatCard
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
          label="Completed deliveries"
          icon={PackageCheck}
          value={completed.isError ? 'Unavailable' : completed.data?.toString()}
          detail="Confirmed by the recipient"
        />
        <StatCard
          tone="rose"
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
      {failures.some((q) => q.isPending) && (
        <Skeleton label="Loading delivery overview" />
      )}
      {failures.map(
        (q, i) =>
          q.isError && <Failure key={i} error={q.error} retry={q.refetch} />,
      )}
      <div className="volunteer-actions">
        <Link className="fg-button fg-button--secondary" to="/volunteer/tasks">Find Available Tasks</Link>
        <Link
          className="fg-button fg-button--primary"
          to={
            current.data?.data.length
              ? '/volunteer/delivery'
              : '/volunteer/tasks'
          }
        >
          {current.data?.data.length
            ? 'Open active delivery'
            : 'Find nearby tasks'}
        </Link>
        <Link
          className="fg-button fg-button--secondary"
          to="/volunteer/history"
        >
          View delivery history
        </Link>
        <a className="fg-button fg-button--secondary" href="#availability">Update Availability</a>
      </div>
      <div className="fg-dashboard-grid">
        <div className="fg-span-7"><DashboardPanel title="Nearby food requests" icon={Box} subtitle="Available tasks near your service point" to="/volunteer/tasks" linkLabel="Find tasks">
          {tasks.isPending ? <Skeleton label="Loading tasks" /> : tasks.isError ? <Failure error={tasks.error} retry={tasks.refetch} /> : tasks.data.data.length ? <ul className="fg-record-list">{tasks.data.data.slice(0, 4).map((job) => <li key={job.id}><div><strong>{label(job.category)} · {amount(job.quantity, job.unit)}</strong><small>{label(job.status)} · Use by {localTime(job.useBy)} ? <ExpiryCountdown useBy={job.useBy} />{job.distanceM !== null ? ` · About ${job.distanceM.toLocaleString()} m away` : ''}</small></div><Link to="/volunteer/tasks">Review task</Link></li>)}</ul> : <EmptyState title="No claimable tasks nearby" description="New opportunities will appear when food is reserved near your service point." />}
        </DashboardPanel></div>
        <div className="fg-span-5"><DashboardPanel title="Your progress" icon={Truck} subtitle="Current delivery activity">
          {current.isPending ? <Skeleton label="Loading progress" /> : current.isError ? <Failure error={current.error} retry={current.refetch} /> : current.data.data[0] ? <DeliveryProgress delivery={delivery.data ?? current.data.data[0]} /> : <EmptyState title="No active delivery" description="Your next delivery progress will appear here." />}
        </DashboardPanel></div>
        <div className="fg-span-8"><DashboardPanel title="Active route and map" to="/volunteer/delivery" linkLabel="Open delivery">
          {delivery.isPending && current.data?.data.length ? <Skeleton label="Loading delivery map" /> : delivery.isError ? <Failure error={delivery.error} retry={delivery.refetch} /> : delivery.data?.pickupLat !== undefined && delivery.data.pickupLng !== undefined && delivery.data.dropoffLat !== undefined && delivery.data.dropoffLng !== undefined ? <><div className="fg-dashboard-map"><Suspense fallback={<Skeleton label="Loading map" />}><MapCanvas markers={[{ point: { lat: delivery.data.pickupLat, lng: delivery.data.pickupLng }, label: 'Pickup', color: '#15803d' }, { point: { lat: delivery.data.dropoffLat, lng: delivery.data.dropoffLng }, label: 'Destination', color: '#f97316' }]} /></Suspense></div><p className="fg-panel-note">{label(delivery.data.status)} · Pickup and destination supplied by the delivery service.</p></> : <EmptyState title="No active route to show" description="Pickup and destination markers appear after assignment when location details are available." />}
        </DashboardPanel></div>
        <div className="fg-span-4"><DashboardPanel title="Assigned IoT device" to="/volunteer/monitoring" linkLabel="View device">
          {delivery.isPending && current.data?.data.length ? <Skeleton label="Loading device" /> : delivery.isError ? <Failure error={delivery.error} retry={delivery.refetch} /> : delivery.data?.iotRequired === false ? <p role="status">IoT monitoring unavailable. Manual food safety verification required. Supervised demonstration/testing only.</p> : delivery.data?.assignment ? <div className="fg-device-summary"><Radio size={28} /><strong>{delivery.data.assignment.code ?? 'Assigned device'}</strong><span>Assigned {localTime(delivery.data.assignment.startAt)}</span><small>{delivery.data.assignment.mode === 'SIMULATED' ? 'Simulated device' : 'Physical device'} · {delivery.data.assignment.enabled ? 'Enabled' : 'Disabled'}</small></div> : <EmptyState title="No device assigned" description="A device can be paired during an eligible active delivery." />}
        </DashboardPanel></div>
        <div className="fg-span-7"><DashboardPanel title="Pickup and delivery overview">
          {fullHistory.isPending ? <Skeleton label="Loading delivery chart" /> : fullHistory.isError ? <Failure error={fullHistory.error} retry={fullHistory.refetch} /> : <DeliveryActivityChart data={Array.from(new Set(fullHistory.data.map((job) => new Date(job.createdAt).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })))).slice(-6).map((name) => { const rows = fullHistory.data.filter((job) => new Date(job.createdAt).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) === name); return { name, pickups: rows.filter((job) => ['DELIVERED', 'REJECTED'].includes(job.status)).length, deliveries: rows.filter((job) => job.status === 'DELIVERED').length }; })} />}
        </DashboardPanel></div>
        <div className="fg-span-5"><DashboardPanel title="Recent activity" to="/volunteer/history">
          {recent.isPending ? <Skeleton label="Loading recent activity" /> : recent.isError ? <Failure error={recent.error} retry={recent.refetch} /> : recent.data.data.length ? <ul className="fg-record-list">{recent.data.data.slice(0, 5).map((job) => <li key={job.id}><div><strong>{label(job.status)}</strong><small>{label(job.category)} · {amount(job.quantity, job.unit)}</small></div><Link to={`/volunteer/history/${job.id}`}>Details</Link></li>)}</ul> : <EmptyState title="No recent activity" description="Delivery outcomes will appear here." />}
        </DashboardPanel></div>
      </div>
    </div>
  );
}
export function Tasks() {
  const navigate = useNavigate();
  const [radius, setRadius] = useState<number>();
  const [focused, setFocused] = useState<Job>();
  const [message, setMessage] = useState('');
  const filters = { ...nearby, radiusM: radius };
  const q = usePages([...keys.list(filters), 'pages'], (cursor) =>
    deliveryApi.list(filters, cursor),
  );
  const detail = useDelivery(focused?.id ?? '');
  const key = useRef('');
  const claim = useMutation({
    mutationFn: (id: string) => deliveryApi.command(id, 'claim', key.current),
    onSuccess: async (_result, id) => {
      notifySuccess(`claim:${id}`, 'Delivery accepted successfully');
      await refreshDeliveries();
      navigate('/volunteer/delivery');
    },
    onError: async (error) => {
      if (
        axios.isAxiosError(error) &&
        [403, 404, 409].includes(error.response?.status ?? 0)
      ) {
        setFocused(undefined);
        setMessage(
          'That task is no longer available to claim. The task list has been refreshed.',
        );
        await refreshDeliveries();
      }
    },
  });
  const jobs = q.data?.pages.flatMap((p) => p.data);
  return (
    <>
      <PageHeader
        title="Available tasks"
        description="Tasks appear after an orphanage reserves nearby food. Be available to receive task notifications."
      />
      <Availability />
      <Card>
        <form
          className="volunteer-actions"
          onSubmit={(e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get('radius');
            setRadius(value ? Number(value) : undefined);
          }}
        >
          <label>
            Search radius (metres)
            <input
              name="radius"
              type="number"
              min="1"
              step="1"
              placeholder="Server default"
            />
          </label>
          <Button type="submit">Apply radius</Button>
        </form>
      </Card>
      {message && <p role="status">{message}</p>}
      {q.isPending && <Skeleton label="Loading nearby tasks" />}
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      {!q.isError && jobs?.length === 0 && (
        <EmptyState
          title="No claimable jobs nearby"
          description="Check that you are available, have no active delivery, and that your service location is current."
        />
      )}
      <div className="volunteer-grid">
        {jobs?.map((j) => (
          <JobCard key={j.id} job={j}>
            <p>Pickup and destination details are shared after assignment.</p>
            <Button
              onClick={() => {
                setMessage('');
                claim.reset();
                key.current = crypto.randomUUID();
                setFocused(j);
              }}
            >
              Review and claim
            </Button>
          </JobCard>
        ))}
      </div>
      <More
        more={q.hasNextPage}
        busy={q.isFetchingNextPage}
        next={() => void q.fetchNextPage()}
      />
      <Dialog
        open={!!focused}
        title="Claim delivery"
        onClose={() => setFocused(undefined)}
      >
        {focused && (
          <>
            <p>
              Collect {amount(focused.quantity, focused.unit)} of{' '}
              {label(focused.category).toLowerCase()} food before{' '}
              {localTime(focused.useBy)}?
            </p>
            {detail.isPending && <Skeleton label="Checking task eligibility" />}
            {detail.isError && <Failure error={detail.error} />}
            {claim.isError && <Failure error={claim.error} />}
            <Button
              disabled={
                claim.isPending ||
                !detail.data?.permittedActions.includes('claim') ||
                detail.isError
              }
              onClick={() => claim.mutate(focused.id)}
            >
              {claim.isPending ? 'Claiming…' : 'Confirm claim'}
            </Button>
          </>
        )}
      </Dialog>
    </>
  );
}
export function History() {
  const [status, setStatus] = useState<(typeof terminal)[number]>();
  const filters = { ...history, status };
  const q = usePages([...keys.list(filters), 'pages'], (cursor) =>
    deliveryApi.list(filters, cursor),
  );
  const rows = q.data?.pages.flatMap((p) => p.data);
  return (
    <>
      <PageHeader
        title="Delivery history"
        description="Review completed, rejected, and cancelled assignments."
      />
      <Card>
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
      </Card>
      {q.isPending && <Skeleton label="Loading delivery history" />}
      {q.isError && <Failure error={q.error} retry={q.refetch} />}
      {!q.isError && rows?.length === 0 && (
        <EmptyState title="No deliveries match this filter" />
      )}
      <div className="volunteer-grid">
        {rows?.map((j) => (
          <JobCard key={j.id} job={j}>
            <HistoryDetail job={j} />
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
function HistoryDetail({ job }: { job: Job }) {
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
        to={'/volunteer/history/' + job.id}
        state={{ category: job.category }}
      >
        View delivery
      </Link>
    </>
  );
}
