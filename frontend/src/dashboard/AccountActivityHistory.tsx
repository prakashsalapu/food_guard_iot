import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { accountClient } from '../auth/api';

const response = z.object({ data: z.array(z.object({ id: z.uuid(), entity_type: z.string(), reason: z.string(), timestamp: z.string() })), nextCursor: z.string().nullable() });
const ist = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const types = [['', 'All recorded operations'], ['DONATION', 'Donations'], ['FOOD_REQUEST', 'Food requests'], ['FOOD_REQUIREMENT', 'Food requirements'], ['DELIVERY', 'Deliveries'], ['USER_APPROVAL', 'Account approval']];

export function AccountActivityHistory({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  const query = useQuery({ queryKey: ['private', 'admin', 'activity-history', userId, type, from, to, cursor], enabled: open,
    queryFn: async () => response.parse((await accountClient.get(`/admin/users/${userId}/activity-history`, { params: { ...(type && { type }), ...(from && { from }), ...(to && { to }), ...(cursor && { cursor }) } })).data) });
  return <section aria-label="Recorded operation history">
    <h2>Recorded operation history</h2>
    <p>Existing business and account approval audit records. Authentication events are not yet available.</p>
    <button className="fg-button fg-button--secondary" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide operation history' : 'Show operation history'}</button>
    {open && <><div className="fg-admin-filters">
      <label>Event type<select value={type} onChange={e => { setType(e.target.value); setCursors([null]); }}>{types.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>From (IST)<input type="date" value={from} onChange={e => { setFrom(e.target.value); setCursors([null]); }} /></label>
      <label>To (IST)<input type="date" value={to} onChange={e => { setTo(e.target.value); setCursors([null]); }} /></label>
    </div>{query.isPending ? <p role="status">Loading history…</p> : query.isError ? <p role="alert">Unable to load history. Check the date range or retry.</p> : <>
      {query.data.data.length ? <ol>{query.data.data.map(item => <li key={item.id}><strong>{item.entity_type.replaceAll('_', ' ')}</strong><p>{item.reason}</p><time dateTime={item.timestamp}>{ist.format(new Date(item.timestamp))} IST</time></li>)}</ol> : <p>No recorded operations for this selection.</p>}
      <div className="fg-admin-pagination"><button disabled={cursors.length === 1} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button><button disabled={!query.data.nextCursor} onClick={() => { if (query.data.nextCursor) setCursors([...cursors, query.data.nextCursor]); }}>Next</button></div>
    </>}</>}
  </section>;
}
