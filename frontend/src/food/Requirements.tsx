import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { authApi, accountClient, apiError } from '../auth/api';
import { LocationSelector, type ServiceLocation } from '../auth/LocationSelector';
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui/foundation';
import { StatusBadge } from '../components/ui/StatusBadge';
import { amount, foodApi, label, localTime, selectableCategories, units } from './api';
import { toLocalInput } from './schema';
import './requirements.css';

const requirement = z.object({ id: z.uuid(), category: z.enum(selectableCategories), quantity: z.string(), unit: z.enum(units), description: z.string(), status: z.string(), requiredBy: z.string(), createdAt: z.string(), address: z.string().nullable(), lat: z.number().nullable(), lng: z.number().nullable(), reservationId: z.string().nullable(), orphanageName: z.string().optional(), distanceM: z.number().nullable().optional(), isMine: z.boolean().default(false) });
export type Requirement = z.infer<typeof requirement>;
export const requirementKey = ['private', 'food', 'requirements'] as const;
export const listRequirements = async () => z.array(requirement).parse((await accountClient.get('/food-requirements')).data.data);

export function Requirements({ role }: { role: 'donor' | 'orphanage' }) {
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('requirement');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('latest');
  const rows = useQuery({ queryKey: [...requirementKey, role], queryFn: listRequirements, refetchInterval: 30000 });
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile, enabled: role === 'orphanage' });
  const [editing, setEditing] = useState<Requirement | null>();
  const [category, setCategory] = useState<string>('COOKED');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<string>('SERVING');
  const [description, setDescription] = useState('');
  const [needed, setNeeded] = useState('');
  const [location, setLocation] = useState<ServiceLocation>();
  const [address, setAddress] = useState('');
  const [message, setMessage] = useState('');
  const refresh = () => cache.invalidateQueries({ queryKey: requirementKey });
  const save = useMutation({ mutationFn: async () => {
    if (!location || !address.trim()) throw new Error('Select and confirm a delivery location.');
    const body = { category, quantity, unit, description, address, location, requiredBy: new Date(needed).toISOString() };
    return editing ? accountClient.patch(`/food-requirements/${editing.id}`, body) : accountClient.post('/food-requirements', body);
  }, onSuccess: async () => { setEditing(undefined); setMessage(''); await refresh(); }, onError: error => setMessage(error instanceof RangeError ? 'Enter a valid needed-by time.' : error instanceof Error && error.message === 'Select and confirm a delivery location.' ? error.message : apiError(error).message) });
  const cancel = useMutation({ mutationFn: (id: string) => accountClient.post(`/food-requirements/${id}/cancel`, {}), onSuccess: refresh });
  function start(row?: Requirement) {
    setEditing(row ?? null); setCategory(row?.category ?? 'COOKED'); setQuantity(row?.quantity ?? ''); setUnit(row?.unit ?? 'SERVING');
    setDescription(row?.description ?? ''); setNeeded(row ? toLocalInput(row.requiredBy).slice(0, 16) : '');
    setAddress(row?.address ?? profile.data?.address ?? ''); setLocation(row?.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : profile.data?.servicePoint); setMessage('');
  }
  return <><PageHeader title={role === 'donor' ? 'Incoming food requests' : 'Request food'} description={role === 'donor' ? 'Food requirements from eligible organizations nearby.' : 'Create and track your food requirements.'} />
    {role === 'orphanage' && editing === undefined && <Button disabled={profile.isPending || profile.isError} onClick={() => start()}>Create Food Request</Button>}
    {role === 'orphanage' && profile.isError && <ErrorState message="Your saved location could not be loaded." retry={() => profile.refetch()} />}
    {role === 'orphanage' && editing !== undefined && <Card><form className="food-form" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      <h2>{editing ? 'Edit food request' : 'Create Food Request'}</h2>
      <label>Food category<select value={category} onChange={e => setCategory(e.target.value)}>{selectableCategories.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label>Required quantity<input required type="number" min={unit === 'SERVING' ? '1' : '0.001'} step={unit === 'SERVING' ? '1' : '0.001'} value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
      <label>Unit<select value={unit} onChange={e => setUnit(e.target.value)}>{units.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label>Needed by<input required type="datetime-local" value={needed} onChange={e => setNeeded(e.target.value)} /></label>
      <label>Description<textarea required maxLength={5000} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <LocationSelector role="ORPHANAGE" value={location} address={address} onAddressChange={setAddress} onInvalidate={() => setLocation(undefined)} onChange={value => { setLocation(value.point); setAddress(value.address); }} addressLabel="Delivery location" />
      {message && <p role="alert">{message}</p>}<Button disabled={save.isPending} type="submit">Save request</Button> <Button type="button" variant="secondary" onClick={() => setEditing(undefined)}>Cancel</Button>
    </form></Card>}
    <div className="requirement-filters"><label>Search requests<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Category, organization or description" /></label><label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>{['PENDING', 'ACCEPTED', 'IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'EXPIRED'].map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>{role === 'donor' && <label>Sort by<select value={sort} onChange={e => setSort(e.target.value)}><option value="latest">Latest</option><option value="distance">Distance</option><option value="urgency">Needed soonest</option></select></label>}</div>
    {rows.isPending ? <Skeleton label="Loading requests" /> : rows.isError ? <ErrorState message={apiError(rows.error).message} retry={() => rows.refetch()} /> : !rows.data.length ? <EmptyState title="No food requests" /> : <>
      {selectedId && <RequirementDetails role={role} row={rows.data.find(row => row.id === selectedId)} onClose={() => setParams(current => { const next = new URLSearchParams(current); next.delete('requirement'); return next; })} />}
      {(() => { const filtered = rows.data.filter(row => (!status || row.status === status) && `${row.description} ${label(row.category)} ${row.orphanageName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => sort === 'distance' ? (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) : sort === 'urgency' ? Date.parse(a.requiredBy) - Date.parse(b.requiredBy) : Date.parse(b.createdAt) - Date.parse(a.createdAt)); return filtered.length ? <div className="requirement-grid">{filtered.map(row => <Card className="requirement-card" key={row.id}><div className="requirement-card-heading"><h2>{label(row.category)}</h2><StatusBadge status={row.status} /></div>{role === 'donor' && row.orphanageName && <strong>{row.orphanageName}</strong>}<strong className="requirement-quantity">{amount(row.quantity, row.unit)}</strong><p className="requirement-description">{row.description}</p>{role === 'donor' && <p className="requirement-location">{row.distanceM != null ? `${(row.distanceM / 1000).toFixed(1)} km away` : 'Distance unavailable'}{row.address ? ` · ${row.address}` : ' · Delivery address shared after fulfilment'}</p>}<p className="requirement-date">Needed by <time dateTime={row.requiredBy}>{localTime(row.requiredBy)}</time></p>
        <div className="requirement-actions"><Button variant="secondary" onClick={() => setParams(current => { const next = new URLSearchParams(current); next.set('requirement', row.id); return next; })}>View details</Button>
        {role === 'orphanage' && row.status === 'PENDING' && Date.parse(row.requiredBy) > Date.now() && <><Button variant="secondary" onClick={() => start(row)}>Edit</Button><Button variant="secondary" disabled={cancel.isPending} onClick={() => cancel.mutate(row.id)}>Cancel request</Button></>}
        {role === 'donor' && row.status === 'PENDING' && Date.parse(row.requiredBy) > Date.now() && <Link className="fg-button fg-button--primary" to={`/donor/create-donation?requirement=${encodeURIComponent(row.id)}`}>Fulfil request</Link>}</div>
      </Card>)}</div> : <EmptyState title="No matching requests" description="Try a different search or status." />; })()}
    </>}
    {cancel.isError && <p role="alert">{apiError(cancel.error).message}</p>}
  </>;
}

function RequirementDetails({ row, role, onClose }: { row?: Requirement; role: 'donor' | 'orphanage'; onClose: () => void }) {
  const reservation = useQuery({ queryKey: ['private', 'food', 'requirement-reservation', row?.reservationId], queryFn: () => foodApi.request(row!.reservationId!), enabled: !!row?.reservationId && (role === 'orphanage' || !!row?.isMine) });
  if (!row) return <Card><p role="status">This request is unavailable in the current results.</p><Button variant="secondary" onClick={onClose}>Close</Button></Card>;
  return <Card className="requirement-details"><div className="requirement-card-heading"><h2>Request details</h2><Button variant="secondary" onClick={onClose}>Close</Button></div><StatusBadge status={row.status} /><dl>{role === 'donor' && row.orphanageName && <><dt>Orphanage</dt><dd>{row.orphanageName}</dd></>}<dt>Food</dt><dd>{label(row.category)} · {amount(row.quantity, row.unit)}</dd><dt>Description</dt><dd>{row.description}</dd><dt>Needed by</dt><dd>{localTime(row.requiredBy)}</dd>{row.address && <><dt>Delivery location</dt><dd>{row.address}</dd></>}{role === 'donor' && !row.address && <><dt>Delivery location</dt><dd>{row.distanceM != null ? `${(row.distanceM / 1000).toFixed(1)} km away. ` : ''}Address shared after fulfilment.</dd></>}</dl>
    {row.reservationId && (role === 'orphanage' || row.isMine) && (reservation.isPending ? <Skeleton label="Loading delivery progress" /> : reservation.isError ? <ErrorState message="Delivery progress unavailable." retry={() => reservation.refetch()} /> : <div><p>Reservation: <StatusBadge status={reservation.data.status} /> · Delivery: <StatusBadge status={reservation.data.deliveryStatus} /></p><div className="requirement-actions"><Link className="fg-button fg-button--secondary" to={`/${role}/donations/${reservation.data.donationId}`}>View donation</Link><Link className="fg-button fg-button--secondary" to={`/${role}/deliveries/${reservation.data.deliveryId}`}>View delivery</Link></div></div>)}
  </Card>;
}
