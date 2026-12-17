import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Box, CircleAlert, HandHeart, PackageCheck, Truck, Users, UserRoundX } from 'lucide-react';
import { apiError } from '../auth/api';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { CategoryDonutChart, CountBarChart } from './Charts';
import { adminApi } from './adminApi';
import { DeliveryProgress } from '../deliveries/Enhancements';
import { DashboardPanel, StatCard, WelcomeBanner } from './Widgets';

const date = (value: string) => new Date(value).toLocaleDateString();
export function AdminDashboard() {
  const query = useQuery({ queryKey: ['private', 'admin-overview'], queryFn: adminApi.overview });
  const data = query.data;
  const t = data?.totals;
  const cards = [
    ['Registered users', t?.users, Users, '/admin/users'], ['Donors', t?.donors, HandHeart, '/admin/users?role=DONOR'], ['Volunteers', t?.volunteers, Users, '/admin/users?role=VOLUNTEER'], ['Orphanages', t?.orphanages, Users, '/admin/users?role=ORPHANAGE'],
    ['Food donations', t?.donations, Box, '/admin/donations'], ['Available', t?.availableDonations, PackageCheck, '/admin/donations?status=AVAILABLE'], ['Reserved', t?.reservedDonations, Box, '/admin/donations?status=RESERVED'],
    ['Active deliveries', t?.activeDeliveries, Truck, '/admin/deliveries?status=ACTIVE'], ['Completed', t?.completedDeliveries, PackageCheck, '/admin/deliveries?status=DELIVERED'], ['Cancelled or rejected', t?.cancelledOrRejectedDeliveries, UserRoundX, '/admin/deliveries?status=CANCELLED_OR_REJECTED'],
  ] as const;
  return <div className="fg-dashboard-page fg-admin-dashboard"><WelcomeBanner role="ADMIN" action={{ label: 'Manage accounts', to: '/admin/users' }} />
    {query.isError && <ErrorState message={apiError(query.error).message} retry={() => void query.refetch()} />}
    <div className="fg-metric-grid">{cards.map(([label, value, Icon, to]) => <Link className="fg-admin-kpi-link" key={label} to={to} aria-label={`View ${label}`}><StatCard label={label} value={value} icon={Icon} loading={query.isPending} error={query.isError} /><ArrowUpRight className="fg-admin-kpi-arrow" size={17} aria-hidden="true" /></Link>)}</div>
    <DashboardPanel title="Quick actions"><div className="fg-quick-actions"><Link to="/admin/users">Manage users</Link><Link to="/admin/donations">Review donations</Link><Link to="/admin/requests">Review requests</Link><Link to="/admin/deliveries">Track deliveries</Link></div></DashboardPanel>
    <div className="fg-dashboard-columns"><DashboardPanel title="Donation activity" icon={Box} subtitle="Donations by month">{query.isPending ? <Skeleton label="Loading donation activity" /> : data && <CountBarChart data={data.months.map(m => ({ name: m.month, count: m.donations }))} />}</DashboardPanel>
      <DashboardPanel title="Completed deliveries by month" icon={Truck}>{query.isPending ? <Skeleton label="Loading delivery activity" /> : data && <CountBarChart data={data.months.map(m => ({ name: m.month, count: m.deliveries }))} color="#f97316" />}</DashboardPanel></div>
    <div className="fg-dashboard-columns"><DashboardPanel title="User distribution" icon={Users}>{query.isPending ? <Skeleton label="Loading user distribution" /> : data && <CategoryDonutChart data={data.distribution} unit="Users" />}</DashboardPanel>
      <DashboardPanel title="Operational status" icon={CircleAlert}><ul className="fg-record-list"><li><CircleAlert size={18} /> Open alerts: {t?.openAlerts ?? (query.isPending ? 'Loading' : 'Unavailable')}</li><li><PackageCheck size={18} /> Enabled devices: {t?.enabledDevices ?? (query.isPending ? 'Loading' : 'Unavailable')}</li></ul><p>Live sensor readings require connected hardware. Review device assignments and alerts in monitoring.</p><div className="fg-quick-actions"><Link to="/admin/donations">Donations</Link><Link to="/admin/requests">Requests</Link><Link to="/admin/deliveries">Deliveries</Link><Link to="/admin/devices">Devices</Link></div></DashboardPanel></div>
    <div className="fg-dashboard-columns"><DashboardPanel title="Recent donations" icon={Box} to="/admin/donations">{query.isPending ? <Skeleton label="Loading recent donations" /> : query.isError ? null : data?.recentDonations.length ? <ul className="fg-record-list">{data.recentDonations.map(d => <li key={d.id}><Link to={`/admin/donations/${d.id}`}><strong>{d.category} · {d.quantity} {d.unit}</strong><small>{d.donorName || d.donorEmail} · {d.status} · {date(d.createdAt)}</small></Link></li>)}</ul> : <EmptyState title="No donations" />}</DashboardPanel>
      <DashboardPanel title="Recent deliveries" icon={Truck} to="/admin/deliveries">{query.isPending ? <Skeleton label="Loading recent deliveries" /> : query.isError ? null : data?.recentDeliveries.length ? <ul className="fg-record-list">{data.recentDeliveries.map(d => <li key={d.id}><div><strong>{d.category} · {d.progressStatus ?? d.status}</strong><DeliveryProgress delivery={d} /><small>{d.orphanage || 'Recipient unavailable'} · {date(d.createdAt)}</small></div></li>)}</ul> : <EmptyState title="No deliveries" />}</DashboardPanel></div>
    <DashboardPanel title="Recent registrations" icon={Users} to="/admin/users">{query.isPending ? <Skeleton label="Loading recent users" /> : query.isError ? null : data?.recentUsers.length ? <ul className="fg-record-list">{data.recentUsers.map(u => <li key={u.id}><Link to={`/admin/users/${u.id}`}><strong>{u.displayName || u.email}</strong><small>{u.role} · {date(u.createdAt)}</small></Link></li>)}</ul> : <EmptyState title="No registrations" />}</DashboardPanel>
  </div>;
}
