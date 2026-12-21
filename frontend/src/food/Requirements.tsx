import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { authApi, accountClient, apiError } from '../auth/api';
import type { ServiceLocation } from '../auth/LocationSelector';
import { Building2, CalendarClock, MapPin, PackageCheck, Radar, RefreshCw, Truck, X, Zap } from 'lucide-react';
import { InlineSelect } from './InlineSelect';
import { DiscoveryRadar } from './NearbyDiscovery';
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/foundation';
import { StatusBadge } from '../components/ui/StatusBadge';
import { amount, foodApi, label, localTime, selectableCategories, units } from './api';
import { toLocalInput } from './schema';
import './requirements.css';

const requirement = z.object({ id: z.uuid(), category: z.enum(selectableCategories), quantity: z.string(), unit: z.enum(units), description: z.string(), urgent: z.boolean().default(false), donorName: z.string().nullish(), status: z.string(), requiredBy: z.string(), createdAt: z.string(), address: z.string().nullable(), lat: z.number().nullable(), lng: z.number().nullable(), reservationId: z.string().nullable(), orphanageName: z.string().optional(), distanceM: z.number().nullable().optional(), isMine: z.boolean().default(false) });
export type Requirement = z.infer<typeof requirement>;
export const requirementKey = ['private', 'food', 'requirements'] as const;
const requirementPage = z.object({ data: z.array(requirement), nextCursor: z.string().nullable().default(null), activeCount: z.number().optional() });
type RequirementQuery = { search?: string; status?: string; sort?: string; cursor?: string; summary?: 'true' };
export const listRequirements = async (params: RequirementQuery = {}) => requirementPage.parse((await accountClient.get('/food-requirements', { params })).data);
export const getRequirement = async (id: string) => z.array(requirement).parse((await accountClient.get('/food-requirements', { params: { id } })).data.data)[0] ?? null;

export function Requirements({ role }: { role: 'donor' | 'orphanage' }) {
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('requirement');
  const [discovering, setDiscovering] = useState(false);
  const [search, setSearch] = useState('');
  const [draftSearch, setDraftSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState(role === 'donor' ? 'priority' : 'latest');
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const cursor = cursors.at(-1);
  const filters = { ...(search ? { search } : {}), ...(status ? { status } : {}), sort, ...(cursor ? { cursor } : {}) };
  const rows = useQuery({ queryKey: [...requirementKey, role, 'page', role === 'donor' ? 'discovery' : filters], enabled: role !== 'donor' || discovering, queryFn: async () => {
    if (role !== 'donor') return listRequirements(filters);
    const data: Requirement[] = [];
    let nextCursor: string | null = null;
    do { const page = await listRequirements({ status: 'PENDING', sort: 'priority', ...(nextCursor ? { cursor: nextCursor } : {}) }); data.push(...page.data); nextCursor = page.nextCursor; } while (nextCursor);
    data.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
    return { data, nextCursor: null };
  } });
  const selectedRow = rows.data?.data.find(row => row.id === selectedId);
  const selected = useQuery({ queryKey: [...requirementKey, role, selectedId], queryFn: () => getRequirement(selectedId!), enabled: !!selectedId && z.uuid().safeParse(selectedId).success && (role === 'donor' || rows.isSuccess) && !selectedRow });
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile, enabled: role === 'orphanage' });
  const [editing, setEditing] = useState<Requirement | null>(null);
  const [category, setCategory] = useState<string>('COOKED');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<string>('SERVING');
  const [description, setDescription] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [needed, setNeeded] = useState('');
  const [location, setLocation] = useState<ServiceLocation>();
  const [address, setAddress] = useState('');
  const [message, setMessage] = useState('');
  const refresh = () => cache.invalidateQueries({ queryKey: requirementKey });
  const save = useMutation({ mutationFn: async () => {
    const deliveryLocation = location ?? profile.data?.servicePoint;
    const deliveryAddress = address || profile.data?.address || '';
    if (!deliveryLocation || !deliveryAddress.trim()) throw new Error('Select and confirm a delivery location.');
    const body = { category, quantity, unit, description, urgent, address: deliveryAddress, location: deliveryLocation, requiredBy: new Date(needed).toISOString() };
    return editing ? accountClient.patch(`/food-requirements/${editing.id}`, body) : accountClient.post('/food-requirements', body);
  }, onSuccess: async () => { start(); await refresh(); }, onError: error => setMessage(error instanceof RangeError ? 'Enter a valid needed-by time.' : error instanceof Error && error.message === 'Select and confirm a delivery location.' ? error.message : apiError(error).message) });
  const cancel = useMutation({ mutationFn: (id: string) => accountClient.post(`/food-requirements/${id}/cancel`, {}), onSuccess: refresh });
  function start(row?: Requirement) {
    setEditing(row ?? null); setCategory(row?.category ?? 'COOKED'); setQuantity(row?.quantity ?? ''); setUnit(row?.unit ?? 'SERVING');
    setDescription(row?.description ?? ''); setUrgent(row?.urgent ?? false); setNeeded(row ? toLocalInput(row.requiredBy).slice(0, 16) : '');
    setAddress(row?.address ?? profile.data?.address ?? ''); setLocation(row?.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : profile.data?.servicePoint); setMessage('');
  }
  const openDetails = (id: string) => setParams(current => { const next = new URLSearchParams(current); next.set('requirement', id); return next; });
  const closeDetails = () => setParams(current => { const next = new URLSearchParams(current); next.delete('requirement'); return next; });
  if (role === 'donor') return <div className="nearby-discovery">
    <header className="nearby-heading"><h1>Incoming food requests</h1><p><MapPin size={16} aria-hidden="true" /> Discover food requirements within 5 km of your location.</p></header>
    {selectedId && (selected.isFetching && !selectedRow ? <Skeleton label="Loading request" /> : selected.isError ? <ErrorState message={apiError(selected.error).message} retry={() => selected.refetch()} /> : <RequirementDetails role="donor" row={selectedRow ?? selected.data ?? undefined} onClose={closeDetails} />)}
    {!discovering || (rows.isFetching && !rows.data) ? <section className="nearby-intro" aria-live="polite"><DiscoveryRadar searching={rows.isFetching} /><h2>{rows.isFetching ? 'Searching nearby' : 'Find food requests near you'}</h2><p>{rows.isFetching ? 'Looking for food requests around your location.' : 'Discover nearby organizations that need food and help fulfil their requirements.'}</p><Button type="button" className="nearby-discover-button" disabled={rows.isFetching} onClick={() => setDiscovering(true)}><Radar size={18} /> {rows.isFetching ? 'Searching…' : 'Discover Nearby Requests'}</Button></section> : rows.isError && !rows.data ? <ErrorState message={apiError(rows.error).message} retry={() => rows.refetch()} /> : <section className="nearby-results" aria-label="Incoming requests"><div className="nearby-results-heading"><div><p className="nearby-eyebrow">YOUR LOCAL COMMUNITY</p><h2>Requests nearby</h2><p>{rows.data?.data.length ?? 0} {(rows.data?.data.length ?? 0) === 1 ? 'request' : 'requests'} found</p></div><div className="nearby-refresh">{rows.isFetching && <><DiscoveryRadar searching compact /><span className="nearby-sr-only" role="status">Refreshing results</span></>}<button type="button" disabled={rows.isFetching} onClick={() => void rows.refetch()}><RefreshCw size={16} /> Refresh Results</button></div></div>{rows.isError && <ErrorState message={apiError(rows.error).message} retry={() => rows.refetch()} />}{rows.data?.data.length ? <div className="requirement-grid">{rows.data.data.map(row => <RequirementCard key={row.id} row={row} role="donor" onDetails={openDetails} />)}</div> : <EmptyState title="No food requests nearby" description="There are no available food requests within 5 km right now. Please check again later." />}</section>}
  </div>;
  return <><PageHeader title="Request food" description="Create and track your food requirements." />
    {role === 'orphanage' && profile.isError && <ErrorState message="Your saved location could not be loaded." retry={() => profile.refetch()} />}
    {role === 'orphanage' && <Card className="requirement-form-card"><form className="food-form requirement-form" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      <h2>{editing ? 'Edit food request' : 'Create Food Request'}</h2>
      <p>Let nearby donors know what food you need.</p>
      <InlineSelect label="Food type" value={category} options={selectableCategories.map(value => ({ value, label: label(value) }))} onChange={setCategory} />
      <div className="requirement-form-row"><label>Required quantity *<input required type="number" min={unit === 'SERVING' ? '1' : '0.001'} step={unit === 'SERVING' ? '1' : '0.001'} value={quantity} onChange={e => setQuantity(e.target.value)} /></label><InlineSelect label="Unit" value={unit} options={units.map(value => ({ value, label: label(value) }))} onChange={setUnit} /></div>
      <label>Required by *<input required type="datetime-local" value={needed} onChange={e => setNeeded(e.target.value)} /></label>
      <fieldset className="requirement-priority"><legend>Request priority</legend><div><button type="button" aria-pressed={!urgent} onClick={() => setUrgent(false)}>Normal</button><button type="button" aria-pressed={urgent} onClick={() => setUrgent(true)}><Zap size={15} /> Urgent</button></div></fieldset>
      <label>Additional instructions (optional)<textarea maxLength={5000} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <div className="requirement-address"><strong>Delivery location</strong><p><MapPin size={16} /> {address || profile.data?.address || (profile.isPending ? 'Loading registered address…' : 'Registered address unavailable')}</p></div>
      {message && <p role="alert">{message}</p>}<Button disabled={save.isPending || profile.isPending || profile.isError} type="submit">{editing ? 'Save changes' : 'Publish Food Request'}</Button>{editing && <Button type="button" variant="secondary" onClick={() => start()}>Cancel editing</Button>}
    </form></Card>}
    <section className="requirement-list" aria-label="Published requests">
    {role === 'orphanage' && <h2 className="requirement-list-heading">Published requests</h2>}
    <form className="requirement-filters" onSubmit={e => { e.preventDefault(); setCursors([undefined]); setSearch(draftSearch.trim()); }}><label>Search requests<input type="search" value={draftSearch} onChange={e => setDraftSearch(e.target.value)} placeholder="Category, organization or description" /></label><Button type="submit" variant="secondary">Search</Button><InlineSelect label="Status" required={false} value={status} options={[{ value: '', label: 'All statuses' }, ...['PENDING', 'ACCEPTED', 'IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'EXPIRED'].map(value => ({ value, label: label(value) }))]} onChange={value => { setCursors([undefined]); setStatus(value); }} /></form>
    {selectedId && rows.isSuccess && (selected.isFetching && !selectedRow ? <Skeleton label="Loading request" /> : selected.isError ? <ErrorState message={apiError(selected.error).message} retry={() => selected.refetch()} /> : <RequirementDetails role={role} row={selectedRow ?? selected.data ?? undefined} onClose={() => setParams(current => { const next = new URLSearchParams(current); next.delete('requirement'); return next; })} />)}
    {rows.isPending ? <Skeleton label="Loading requests" /> : rows.isError ? <ErrorState message={apiError(rows.error).message} retry={() => rows.refetch()} /> : !rows.data.data.length ? <Card className="requirement-empty"><EmptyState title={search || status ? 'No matching requests' : 'No food requests'} /></Card> : <>
      <div className="requirement-grid">{rows.data.data.map(row => <RequirementCard key={row.id} row={row} role="orphanage" onDetails={openDetails} onEdit={start} onCancel={id => cancel.mutate(id)} cancelPending={cancel.isPending} />)}</div>
    </>}
    {rows.isSuccess && (cursors.length > 1 || rows.data.nextCursor) && <div className="requirement-actions requirement-pagination"><Button variant="secondary" disabled={cursors.length === 1 || rows.isFetching} onClick={() => setCursors(current => current.slice(0, -1))}>Previous</Button><Button variant="secondary" disabled={!rows.data.nextCursor || rows.isFetching} onClick={() => { if (rows.data.nextCursor) setCursors(current => [...current, rows.data.nextCursor!]); }}>Next</Button></div>}
    {cancel.isError && <p role="alert">{apiError(cancel.error).message}</p>}
    </section>
  </>;
}

function RequirementCard({ row, role, onDetails, onEdit, onCancel, cancelPending }: { row: Requirement; role: 'donor' | 'orphanage'; onDetails: (id: string) => void; onEdit?: (row: Requirement) => void; onCancel?: (id: string) => void; cancelPending?: boolean }) {
  return <Card className="requirement-card"><div className="requirement-card-heading"><div className="requirement-organization"><span className="requirement-organization-icon"><Building2 size={19} /></span><div><strong>{role === 'donor' ? row.orphanageName || 'Orphanage' : 'Your food request'}</strong>{role === 'donor' && <p className="requirement-location">{row.distanceM != null ? `${(row.distanceM / 1000).toFixed(1)} km away` : 'Distance unavailable'}</p>}</div></div><span className={row.urgent ? 'requirement-urgent' : 'requirement-normal'}>{row.urgent ? '? Urgent' : 'Normal'}</span></div><h2>Food required: {label(row.category)}</h2><dl className="requirement-facts"><div><dt>Food type</dt><dd>{label(row.category)}</dd></div><div><dt>Quantity</dt><dd>{amount(row.quantity, row.unit)}</dd></div><div><dt>Required by</dt><dd><time dateTime={row.requiredBy}>{localTime(row.requiredBy)}</time></dd></div><div><dt>Status</dt><dd><StatusBadge status={row.status} /></dd></div></dl>{role === 'orphanage' && row.donorName && <p>Donor: {row.donorName}</p>}{row.description && <p className="requirement-description">{row.description}</p>}
    <div className="requirement-actions"><Button variant="secondary" onClick={() => onDetails(row.id)}>View details</Button>{role === 'orphanage' && row.status === 'PENDING' && Date.parse(row.requiredBy) > Date.now() && <><Button variant="secondary" onClick={() => onEdit?.(row)}>Edit</Button><Button variant="secondary" disabled={cancelPending} onClick={() => onCancel?.(row.id)}>Cancel request</Button></>}{role === 'donor' && row.status === 'PENDING' && Date.parse(row.requiredBy) > Date.now() && <Link className="fg-button fg-button--primary" to={`/donor/create-donation?requirement=${encodeURIComponent(row.id)}`}>Fulfil request</Link>}</div>
  </Card>;
}

function RequirementDetails({ row, role, onClose }: { row?: Requirement; role: 'donor' | 'orphanage'; onClose: () => void }) {
  const reservation = useQuery({ queryKey: ['private', 'food', 'requirement-reservation', row?.reservationId], queryFn: () => foodApi.request(row!.reservationId!), enabled: !!row?.reservationId && (role === 'orphanage' || !!row?.isMine) });
  if (!row) return <Card><p role="status">This request is unavailable in the current results.</p><Button variant="secondary" onClick={onClose}>Close</Button></Card>;
  return <Card className="requirement-details">
    <div className="requirement-detail-header"><div><span className="requirement-detail-eyebrow">FOOD REQUEST</span><h2>Request details</h2></div><button className="requirement-detail-close" type="button" onClick={onClose} aria-label="Close request details"><X size={18} aria-hidden="true" /></button></div>
    <div className="requirement-detail-summary"><div className="requirement-detail-summary-icon"><PackageCheck size={20} aria-hidden="true" /></div><div className="requirement-detail-summary-copy"><span>Requested food</span><strong>{label(row.category)}</strong><p>{amount(row.quantity, row.unit)}</p></div><StatusBadge status={row.status} /></div>
    <dl className="requirement-detail-fields">
      {role === 'donor' && row.orphanageName && <div><dt>Orphanage</dt><dd>{row.orphanageName}</dd></div>}
      <div><dt><CalendarClock size={15} aria-hidden="true" /> Required by</dt><dd><time dateTime={row.requiredBy}>{localTime(row.requiredBy)}</time></dd></div>
      {row.description && <div><dt>Additional instructions</dt><dd>{row.description}</dd></div>}
      {(row.address || role === 'donor') && <div><dt><MapPin size={15} aria-hidden="true" /> Delivery location</dt><dd>{row.address || <>{row.distanceM != null ? `${(row.distanceM / 1000).toFixed(1)} km away. ` : ''}Address shared after fulfilment.</>}</dd></div>}
    </dl>
    {row.reservationId && (role === 'orphanage' || row.isMine) && (reservation.isPending ? <Skeleton label="Loading delivery progress" /> : reservation.isError ? <ErrorState message="Delivery progress unavailable." retry={() => reservation.refetch()} /> : <div className="requirement-detail-delivery"><h3><Truck size={17} aria-hidden="true" /> Delivery progress</h3><div className="requirement-detail-statuses"><div><span>Reservation</span><StatusBadge status={reservation.data.status} /></div><div><span>Delivery</span><StatusBadge status={reservation.data.deliveryStatus} /></div></div><div className="requirement-actions"><Link className="fg-button fg-button--secondary" to={`/${role}/donations/${reservation.data.donationId}`}>View donation</Link><Link className="fg-button fg-button--secondary" to={`/${role}/deliveries/${reservation.data.deliveryId}`}>View delivery</Link></div></div>)}
  </Card>;
}
