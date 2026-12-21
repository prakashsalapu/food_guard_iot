import { FoodCard, FoodDetails } from '../food/FoodDisplay';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { accountClient, apiError } from '../auth/api';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/foundation';
import { adminApi } from './adminApi';
import type { AdminDonation, AdminRequest, AdminDelivery } from './adminApi';
import { ParticipantDetail } from '../deliveries/Participant';
import { InlineSelect } from '../food/DonationForm';
import { amount, label, localTime } from '../food/api';
import { NotificationGroups, notificationPath, notificationSchema } from './Notifications';

type Kind = 'donations' | 'requests' | 'deliveries';
type RecordPage = { data: (AdminDonation | AdminRequest | AdminDelivery)[]; total: number; page: number; pages: number };
type Detail = Awaited<ReturnType<typeof adminApi.donation>> | Awaited<ReturnType<typeof adminApi.user>> | Awaited<ReturnType<typeof adminApi.delivery>>;
const states: Record<Kind, string[]> = { donations: ['AVAILABLE','RESERVED','IN_DELIVERY','DISTRIBUTED','REJECTED','CANCELLED','EXPIRED'], requests: ['ACCEPTED','CANCELLED'], deliveries: ['AWAITING_CLAIM','ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD','DELIVERED','REJECTED','CANCELLED'] };
const labels: Record<Kind, string> = { donations: 'Food donations', requests: 'Food requests', deliveries: 'Deliveries' };
const date = (value: string | null) => value ? localTime(value) : '—';
export function AdminRecords({ kind }: { kind: Kind }) {
  const [requestView, setRequestView] = useState<'reservations' | 'requirements'>('reservations');
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get('status') ?? '';
  const allowedStatuses = kind === 'deliveries' ? [...states[kind], 'ACTIVE', 'CANCELLED_OR_REJECTED'] : states[kind];
  const status = allowedStatuses.includes(statusParam) ? statusParam : '';
  const setStatus = (value: string) => setSearchParams(current => { const next = new URLSearchParams(current); if (value) next.set('status', value); else next.delete('status'); return next; });
  const params = { page, limit: 20, ...(search ? { search } : {}), ...(status ? { status } : {}) };
  const query = useQuery({ queryKey: ['private', 'admin', kind, params], queryFn: async (): Promise<RecordPage> => kind === 'donations' ? await adminApi.donations(params) : kind === 'requests' ? await adminApi.requests(params) : await adminApi.deliveries(params), enabled: kind !== 'requests' || requestView === 'reservations' });
  if (kind === 'requests' && import.meta.env.VITE_FOOD_REQUIREMENTS_ENABLED === 'true' && requestView === 'requirements') return <><PageHeader eyebrow="Administrator workspace" title="Food requests" description="Platform records and current lifecycle state." /><button type="button" onClick={() => setRequestView('reservations')}>View donation reservations</button><AdminRequirements /></>;
  return <><PageHeader eyebrow="Administrator workspace" title={labels[kind]} description="Platform records and current lifecycle state." />
    {kind === 'requests' && import.meta.env.VITE_FOOD_REQUIREMENTS_ENABLED === 'true' && <button type="button" onClick={() => setRequestView('requirements')}>View orphanage requests</button>}
    <Card><form className="fg-admin-filters" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(draft.trim()); }}><label>Search<input value={draft} maxLength={160} onChange={event => setDraft(event.target.value)} placeholder="Description or account email" /></label><InlineSelect required={false} label="Status" value={status} options={[{ value: '', label: 'All statuses' }, ...(kind === 'deliveries' ? [{ value: 'ACTIVE', label: 'Active deliveries' }, { value: 'CANCELLED_OR_REJECTED', label: 'Cancelled or rejected' }] : []), ...states[kind].map(value => ({ value, label: label(value) }))]} onChange={value => { setPage(1); setStatus(value); }} /><button type="submit" className="fg-button fg-button--primary">Search</button></form>
    {query.isPending ? <Skeleton label={`Loading ${labels[kind]}`} /> : query.isError ? <ErrorState message={apiError(query.error).message} retry={() => query.refetch()} /> : !query.data?.data.length ? <EmptyState title="No records found" /> : <>{kind === 'donations' ? <div className="food-grid">{query.data.data.map(row => 'donorEmail' in row ? <FoodCard key={row.id} food={row} href={`/admin/donations/${row.id}`} /> : null)}</div> : <div className="food-grid">{query.data.data.map(row => 'donation' in row ? <FoodCard key={row.id} food={{ ...row.donation, status: row.status }} href={'delivery' in row ? `/admin/donations/${row.donation.id}` : `/admin/deliveries/${row.id}`} /> : null)}</div>}<div className="fg-admin-pagination"><span>Page {query.data.page} of {Math.max(1, query.data.pages)} · {query.data.total} records</span><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><button disabled={page >= query.data.pages} onClick={() => setPage(page + 1)}>Next</button></div></>}
    </Card></>;
}
function AdminRequirements() {
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const query = useQuery({ queryKey: ['private', 'admin', 'requirements', page, search, status], queryFn: () => adminApi.requirements({ page, limit: 20, ...(search ? { search } : {}), ...(status ? { status } : {}) }) });
  return <Card><form className="fg-admin-filters" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(draft.trim()); }}>
    <label>Search<input value={draft} maxLength={160} onChange={event => setDraft(event.target.value)} /></label>
    <InlineSelect required={false} label="Status" value={status} options={[{ value: '', label: 'All statuses' }, ...['PENDING','ACCEPTED','IN_PROGRESS','FULFILLED','CANCELLED','EXPIRED'].map(value => ({ value, label: label(value) }))]} onChange={value => { setPage(1); setStatus(value); }} />
    <button type="submit" className="fg-button fg-button--primary">Search</button>
  </form>{query.isPending ? <Skeleton label="Loading requests" /> : query.isError ? <ErrorState message={apiError(query.error).message} retry={() => query.refetch()} /> : !query.data.data.length ? <EmptyState title="No records found" /> : <><div className="food-grid">{query.data.data.map(row => <Card key={row.id}><h2>{row.orphanageName}</h2><p>{label(row.category)} · {amount(row.quantity, row.unit)} · {row.urgent ? 'Urgent' : 'Normal'}</p><p>{label(row.status)} · Needed by {localTime(row.requiredBy)}</p>{row.donorName && <p>Donor: {row.donorName}</p>}{row.deliveryId && <Link to={`/admin/deliveries/${row.deliveryId}`}>View delivery ({label(row.deliveryStatus ?? '')})</Link>}</Card>)}</div><div className="fg-admin-pagination"><span>Page {query.data.page} of {Math.max(1, query.data.pages)} · {query.data.total} records</span><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><button disabled={page >= query.data.pages} onClick={() => setPage(page + 1)}>Next</button></div></>}</Card>;
}
export function AdminRecordDetail({ kind }: { kind: 'donations' | 'users' | 'deliveries' }) {
  if (kind === 'deliveries') return <ParticipantDetail role="admin" />;
  return <AdministrativeRecordDetail kind={kind} />;
}
function AdministrativeRecordDetail({ kind }: { kind: 'donations' | 'users' | 'deliveries' }) {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['private', 'admin', kind, id], enabled: !!id, queryFn: async (): Promise<Detail> => kind === 'donations' ? await adminApi.donation(id!) : kind === 'deliveries' ? await adminApi.delivery(id!) : await adminApi.user(id!) });
  return <><PageHeader eyebrow="Administrator workspace" title={kind === 'donations' ? 'Donation details' : kind === 'deliveries' ? 'Delivery details' : 'Account details'} description="Record details and recent activity." />
    {query.isPending ? <Skeleton label="Loading details" /> : query.isError ? <ErrorState message={apiError(query.error).message} retry={() => query.refetch()} /> : query.data && <Card className="fg-admin-record-detail">{'donorEmail' in query.data && <FoodDetails food={query.data} />}<dl className="fg-admin-detail">
      {'donorEmail' in query.data ? null : 'requestId' in query.data ? <><dt>Food</dt><dd><Link to={`/admin/donations/${query.data.donation.id}`}>{query.data.donation.description}</Link></dd><dt>Status</dt><dd>{query.data.status}</dd><dt>Created</dt><dd>{date(query.data.createdAt)}</dd><dt>Picked up</dt><dd>{date(query.data.pickupAt)}</dd><dt>Completed</dt><dd>{date(query.data.completedAt)}</dd><dt>Pickup</dt><dd>{query.data.donation.pickupAddress}</dd><dt>Destination</dt><dd>{query.data.orphanage.address || 'Unavailable'}</dd><dt>Orphanage</dt><dd>{query.data.orphanage.displayName || query.data.orphanage.email}</dd><dt>Volunteer</dt><dd>{query.data.volunteer?.displayName || query.data.volunteer?.email || 'Unassigned'}</dd></> : <><dt>Email</dt><dd>{query.data.email}</dd><dt>Name</dt><dd>{query.data.profile?.displayName || 'Unavailable'}</dd><dt>Role</dt><dd>{query.data.role}</dd><dt>Account</dt><dd>{query.data.approval}</dd><dt>Donations</dt><dd>{query.data.counts.donations}</dd><dt>Requests</dt><dd>{query.data.counts.requests}</dd><dt>Delivered</dt><dd>{query.data.counts.received + query.data.counts.volunteered}</dd></>}
    </dl>{'donorEmail' in query.data ? <><h2>Reservations</h2>{query.data.requests.length ? <ul>{query.data.requests.map(r => <li key={r.id}>{r.orphanageName || r.orphanageEmail} · {r.status} · {r.delivery?.status || 'No delivery'} · {date(r.createdAt)}</li>)}</ul> : <EmptyState title="No reservations" />}<h2>History</h2>{query.data.history.map(h => <p key={h.id}>{date(h.timestamp)} · {h.from_state || 'Created'} → {h.to_state || 'Updated'} · {h.reason}</p>)}</> : 'requestId' in query.data ? <><h2>Device assignments</h2>{query.data.assignments.length ? <ul>{query.data.assignments.map(a => <li key={a.start_at}>{a.device.code} ({a.device.mode === 'SIMULATED' ? 'Simulated' : 'Physical'}) · {date(a.start_at)} to {date(a.end_at)}</li>)}</ul> : <EmptyState title="No assigned device" />}<h2>Alerts</h2>{query.data.alerts.length ? <ul>{query.data.alerts.map(a => <li key={a.id}>{a.severity} · {a.cause} · {a.status} · {date(a.created_at)}</li>)}</ul> : <EmptyState title="No alerts" />}<h2>Lifecycle history</h2>{query.data.history.length ? query.data.history.map(h => <p key={h.id}>{date(h.timestamp)} · {h.from_state || 'Created'} → {h.to_state || 'Updated'} · {h.reason}</p>) : <EmptyState title="No history entries" />}</> : <><h2>Account activity</h2>{query.data.activity.length ? query.data.activity.map(a => <p key={a.id}>{date(a.timestamp)} · {a.entity_type} · {a.reason}</p>) : <EmptyState title="No recent account activity" />}</>}
    </Card>}</>;
}
export function AdminNotifications() {
  const schema = z.object({ data: z.object({ items: z.array(notificationSchema), unread: z.number() }) });
  const navigate = useNavigate();
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ['private', 'admin-notifications'], queryFn: async () => schema.parse((await accountClient.get('/notifications')).data) });
  const refresh = () => { void cache.invalidateQueries({ queryKey: ['private', 'admin-notifications'] }); void cache.invalidateQueries({ queryKey: ['private', 'notifications'] }); };
  const mark = useMutation({ mutationFn: (id: string) => accountClient.patch(`/notifications/${id}`, { read: true }), onSuccess: refresh });
  const all = useMutation({ mutationFn: () => accountClient.post('/notifications/read-all'), onSuccess: refresh });
  return <><PageHeader eyebrow="Administrator workspace" title="Notifications" description="Events addressed to your administrator account." /><Card className="fg-notification-page">{query.isPending ? <Skeleton label="Loading notifications" /> : query.isError ? <ErrorState message={apiError(query.error).message} retry={() => query.refetch()} /> : <><div className="fg-notification-toolbar"><span>{query.data?.data.unread ?? 0} unread</span><button type="button" disabled={!query.data?.data.unread || all.isPending || mark.isPending} onClick={() => all.mutate()}>Mark all read</button></div>{(mark.isError || all.isError) && <p role="alert">{apiError(mark.error || all.error).message}</p>}{query.data?.data.items.length ? <NotificationGroups items={query.data.data.items} onOpen={item => { if (!item.readAt) mark.mutate(item.id); navigate(notificationPath(item, 'ADMIN')); }} /> : <EmptyState title="No notifications" />}</>}</Card></>;
}

