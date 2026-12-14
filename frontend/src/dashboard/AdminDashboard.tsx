import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Radio, Users, UserCheck, UserRoundX } from 'lucide-react';
import { accountClient, apiError } from '../auth/api';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { DashboardPanel, StatCard, WelcomeBanner } from './Widgets';

const page = z.object({ data: z.array(z.object({ id: z.uuid(), email: z.string(), role: z.string(), approval: z.string(), verified: z.boolean() })), nextCursor: z.string().nullable() });
export function AdminDashboard() {
  const users = useQuery({ queryKey: ['private', 'admin-users', null], queryFn: async () => page.parse((await accountClient.get('/admin/users', { params: { limit: 25 } })).data) });
  const rows = users.data?.data ?? [];
  return <div className="fg-dashboard-page"><WelcomeBanner role="ADMIN" action={{ label: 'Manage accounts', to: '/admin/users' }} />
    <div className="fg-metric-grid">
      <StatCard label="Accounts on this page" value={rows.length} icon={Users} loading={users.isPending} error={users.isError} detail={users.data?.nextCursor ? 'More on user management page' : 'First page'} />
      <StatCard label="Pending on this page" value={rows.filter((row) => row.approval === 'PENDING').length} icon={UserCheck} tone="orange" loading={users.isPending} error={users.isError} />
      <StatCard label="Suspended on this page" value={rows.filter((row) => row.approval === 'SUSPENDED').length} icon={UserRoundX} tone="rose" loading={users.isPending} error={users.isError} />
      <StatCard label="Device registry" value="Open" icon={Radio} tone="lime" detail="Review devices and assignments" />
    </div>
    <div className="fg-dashboard-columns"><DashboardPanel title="Participant accounts" to="/admin/users" linkLabel="View all accounts">
      {users.isPending ? <Skeleton label="Loading accounts" /> : users.isError ? <ErrorState message={apiError(users.error).message} retry={() => void users.refetch()} /> : rows.length ? <ul className="fg-record-list">{rows.slice(0, 6).map((row) => <li key={row.id}><div><strong>{row.email}</strong><small>{row.role} · {row.approval} · {row.verified ? 'Verified' : 'Email unverified'}</small></div></li>)}</ul> : <EmptyState title="No participant accounts" />}
    </DashboardPanel><DashboardPanel title="Operations"><p>Account review and device registration are available in this workspace. Platform wide donation, delivery and alert totals need aggregate APIs.</p><div className="fg-quick-actions"><Link to="/admin/users">User management</Link><Link to="/admin/devices">Device registry</Link></div></DashboardPanel></div>
  </div>;
}
