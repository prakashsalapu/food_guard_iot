import { useRef, useState } from 'react';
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
  MetricCard,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { Dialog } from '../components/ui/feedback';
import { amount, label, localTime } from '../food/api';
import { Failure, More, usePages } from '../food/shared';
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
    <Card className="fg-availability volunteer-availability">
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
        <time dateTime={job.useBy}>{localTime(job.useBy)}</time>
      </p>
      {children}
    </Card>
  );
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
    <>
      <PageHeader
        title="Volunteer dashboard"
        description="Manage your availability and follow your deliveries."
      />
      <Availability />
      <div className="fg-metric-grid">
        <MetricCard
          label="Nearby tasks"
          icon={Box}
          value={
            tasks.data
              ? tasks.data.nextCursor
                ? tasks.data.data.length + '+'
                : String(tasks.data.data.length)
              : undefined
          }
          detail="Claimable at your service point"
        />
        <MetricCard
          label="Active delivery"
          icon={Truck}
          value={current.data ? String(current.data.data.length) : undefined}
          detail={
            current.data?.data[0]
              ? label(current.data.data[0].status)
              : 'Current assignments'
          }
        />
        <MetricCard
          label="Completed deliveries"
          icon={PackageCheck}
          value={completed.data?.toString()}
          detail="Confirmed by the recipient"
        />
        <MetricCard
          label="Assigned device"
          icon={Radio}
          value={delivery.data?.assignment?.code}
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
      </div>
      <h2>Nearby tasks</h2>
      {tasks.data?.data.length === 0 && (
        <EmptyState
          title="No claimable jobs nearby"
          description="Check your availability and service location."
        />
      )}
      <div className="volunteer-grid">
        {tasks.data?.data.slice(0, 3).map((j) => (
          <JobCard key={j.id} job={j}>
            <Link to="/volunteer/tasks">Open task board</Link>
          </JobCard>
        ))}
      </div>
      <h2>Recent history</h2>
      {recent.data?.data.length === 0 && (
        <EmptyState title="No delivery history yet" />
      )}
      <div className="volunteer-grid">
        {recent.data?.data.slice(0, 3).map((j) => (
          <JobCard key={j.id} job={j}>
            <Link
              to={'/volunteer/history/' + j.id}
              state={{ category: j.category }}
            >
              View delivery
            </Link>
          </JobCard>
        ))}
      </div>
    </>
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
    onSuccess: async () => {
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
        description="Find a reserved food lot you can collect near your service point."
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
