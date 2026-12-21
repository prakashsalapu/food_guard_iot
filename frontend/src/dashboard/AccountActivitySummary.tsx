import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { accountClient } from '../auth/api';

const schema = z.object({ data: z.object({ activeSessions: z.number().int().nonnegative(), lastSeen: z.string().nullable() }) });
const ist = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export function AccountActivitySummary({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: ['private', 'admin', 'activity-summary', userId], enabled: open,
    queryFn: async () => schema.parse((await accountClient.get(`/admin/users/${userId}/activity-summary`)).data).data });
  return <section aria-label="Account activity summary">
    <button className="fg-button fg-button--secondary" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide session summary' : 'Show session summary'}</button>
    {open && (query.isPending ? <p role="status">Loading session summary…</p> : query.isError ? <p role="alert">Unable to load session summary. <button type="button" onClick={() => void query.refetch()}>Retry</button></p> : <dl className="fg-admin-detail">
      <dt>Active device sessions</dt><dd>{query.data.activeSessions}</dd>
      <dt>Last recorded session activity</dt><dd>{query.data.lastSeen ? `${ist.format(new Date(query.data.lastSeen))} IST` : 'Unavailable'}<small> Includes sign-in, token refresh and authenticated requests. This does not indicate that the user is currently active.</small></dd>
      <dt>Last successful login</dt><dd>Unavailable</dd>
      <dt>Successful login count</dt><dd>Unavailable</dd>
    </dl>)}
  </section>;
}
