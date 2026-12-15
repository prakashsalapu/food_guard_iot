import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { accountClient, apiError } from '../auth/api';
import { useAuth } from '../auth/store';
import { ProfileAvatar } from '../auth/ProfileAvatar';
import { queryClient } from '../lib/query-client';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, PageHeader, Pagination, Skeleton } from '../components/ui/foundation';

const resultSchema = z.object({ data: z.array(z.object({ id: z.uuid(), email: z.string(), role: z.string(), approval: z.string(), verified: z.boolean(), createdAt: z.string(), displayName: z.string().nullable(), available: z.boolean(), hasImage: z.boolean().optional() })), nextCursor: z.string().nullable() });
export function AdminUsers({ volunteers = false }: { volunteers?: boolean }) {
  const self = useAuth(state => state.user?.id);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const roleParam = searchParams.get('role') ?? '';
  const role = volunteers ? 'VOLUNTEER' : ['ADMIN', 'DONOR', 'ORPHANAGE', 'VOLUNTEER'].includes(roleParam) ? roleParam : '';
  const setRole = (value: string) => setSearchParams(current => { const next = new URLSearchParams(current); if (value) next.set('role', value); else next.delete('role'); return next; });
  const [approval, setApproval] = useState('');
  const [chosen, setChosen] = useState<{ id: string; email: string; next: 'APPROVED' | 'SUSPENDED' } | null>(null);
  const [reason, setReason] = useState('');
  const cursor = cursors.at(-1);
  const users = useQuery({ queryKey: ['private', 'admin-users', cursor, search, role, approval], queryFn: async () => resultSchema.parse((await accountClient.get('/admin/users', { params: { limit: 25, ...(cursor ? { cursor } : {}), ...(search ? { search } : {}), ...(role ? { role } : {}), ...(approval ? { approval } : {}) } })).data) });
  const change = useMutation({ mutationFn: async () => { if (!chosen) throw new Error('No account selected.'); await accountClient.patch(`/admin/users/${chosen.id}`, { approval: chosen.next, reason: reason.trim() }); }, onSuccess: async () => { setChosen(null); setReason(''); await Promise.all([queryClient.invalidateQueries({ queryKey: ['private', 'admin-users'] }), queryClient.invalidateQueries({ queryKey: ['private', 'admin-overview'] })]); } });
  const reset = () => setCursors([null]);
  return <><PageHeader eyebrow="Administrator workspace" title={volunteers ? 'Volunteers' : 'User management'} description="Find accounts, inspect activity, and manage access." />
    <Card><form className="fg-admin-filters" onSubmit={event => { event.preventDefault(); reset(); setSearch(draft.trim()); }}><label>Search<input value={draft} maxLength={160} onChange={event => setDraft(event.target.value)} placeholder="Email or name" /></label>{!volunteers && <label>Role<select value={role} onChange={event => { reset(); setRole(event.target.value); }}><option value="">All roles</option>{['ADMIN','DONOR','ORPHANAGE','VOLUNTEER'].map(value => <option key={value}>{value}</option>)}</select></label>}<label>Status<select value={approval} onChange={event => { reset(); setApproval(event.target.value); }}><option value="">All statuses</option>{['APPROVED','PENDING','SUSPENDED'].map(value => <option key={value}>{value}</option>)}</select></label><Button type="submit">Search</Button></form>
      {users.isPending ? <Skeleton label="Loading users" /> : users.isError ? <ErrorState message={apiError(users.error).message} retry={() => void users.refetch()} /> : users.data.data.length === 0 ? <EmptyState title="No accounts found" /> : <><DataTable headers={['Account', 'Role', 'Status', 'Email', 'Availability', 'Action']}>{users.data.data.map(user => <tr key={user.id}><td><span className="fg-admin-user-identity"><ProfileAvatar className="fg-avatar" name={user.displayName || user.email} imageUrl={user.hasImage ? 'available' : null} userId={user.id} /><Link to={`/admin/users/${user.id}`}>{user.displayName || user.email}</Link></span></td><td>{user.role}</td><td><Badge>{user.approval === 'SUSPENDED' ? 'Suspended' : user.approval === 'PENDING' ? 'Pending' : 'Active'}</Badge></td><td>{user.verified ? 'Verified' : 'Unverified'}</td><td>{user.role === 'VOLUNTEER' ? user.available ? 'Available' : 'Unavailable' : '—'}</td><td>{user.id === self ? 'Your account' : <button type="button" onClick={() => { setChosen({ id: user.id, email: user.email, next: user.approval === 'SUSPENDED' ? 'APPROVED' : 'SUSPENDED' }); setReason(''); }}>{user.approval === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}</button>}</td></tr>)}</DataTable><Pagination><Button variant="secondary" disabled={cursors.length === 1} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</Button><Button variant="secondary" disabled={!users.data.nextCursor} onClick={() => setCursors([...cursors, users.data.nextCursor])}>Next</Button></Pagination></>}
    </Card>{chosen && <div className="fg-admin-confirm" role="dialog" aria-modal="true" aria-label="Confirm account change"><Card><h2>{chosen.next === 'SUSPENDED' ? 'Suspend account' : 'Reactivate account'}</h2><p>{chosen.email}</p><label>Reason<input value={reason} maxLength={500} onChange={event => setReason(event.target.value)} required autoFocus /></label>{change.isError && <p role="alert">{apiError(change.error).message}</p>}<div className="fg-admin-confirm-actions"><Button variant="secondary" onClick={() => setChosen(null)}>Cancel</Button><Button disabled={!reason.trim() || change.isPending} onClick={() => change.mutate()}>{change.isPending ? 'Saving…' : 'Confirm'}</Button></div></Card></div>}</>;
}
