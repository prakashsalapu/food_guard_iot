import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Box, CircleAlert, HandHeart, PackageCheck, Truck, Users, UserRoundX } from 'lucide-react';
import { apiError } from '../auth/api';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { CategoryDonutChart, CountBarChart } from './Charts';
import { adminApi } from './adminApi';
import { DashboardPanel, StatCard, WelcomeBanner } from './Widgets';

const date = (value: string) => new Date(value).toLocaleDateString();
export function AdminDashboard() {
  const query = useQuery({ queryKey: ['private', 'admin-overview'], queryFn: adminApi.overview });
  const data = query.data;
  const t = data?.totals;
  const cards = [
    ['Registered users', t?.users, Users], ['Donors', t?.donors, HandHeart], ['Volunteers', t?.volunteers, Users], ['Orphanages', t?.orphanages, Users],
    ['Food donations', t?.donations, Box], ['Available', t?.availableDonations, PackageCheck], ['Reserved', t?.reservedDonations, Box],
    ['Active deliveries', t?.activeDeliveries, Truck], ['Completed', t?.completedDeliveries, PackageCheck], ['Cancelled or rejected', t?.cancelledOrRejectedDeliveries, UserRoundX],
  ] as const;
  return <div className="fg-dashboard-page"><WelcomeBanner role="ADMIN" action={{ label: 'Manage accounts', to: '/admin/users' }} />
    {query.isError && <ErrorState message={apiError(query.error).message} retry={() => void query.refetch()} />}
    <div className="fg-metric-grid">{cards.map(([label, value, Icon]) => <StatCard key={label} label={label} value={value} icon={Icon} loading={query.isPending} error={query.isError} />)}</div>
    <div className="fg-dashboard-columns"><DashboardPanel title="Donation activity">{query.isPending ? <Skeleton label="Loading donation activity" /> : data && <CountBarChart data={data.months.map(m => ({ name: m.month, count: m.donations }))} />}</DashboardPanel>
      <DashboardPanel title="Completed deliveries by month">{query.isPending ? <Skeleton label="Loading delivery activity" /> : data && <CountBarChart data={data.months.map(m => ({ name: m.month, count: m.deliveries }))} color="#f97316" />}</DashboardPanel></div>
    <div className="fg-dashboard-columns"><DashboardPanel title="User distribution">{query.isPending ? <Skeleton label="Loading user distribution" /> : data && <CategoryDonutChart data={data.distribution} unit="Users" />}</DashboardPanel>
      <DashboardPanel title="Operational status"><ul className="fg-record-list"><li><CircleAlert size={18} /> Open alerts: {t?.openAlerts ?? (query.isPending ? 'Loading' : 'Unavailable')}</li><li><PackageCheck size={18} /> Enabled devices: {t?.enabledDevices ?? (query.isPending ? 'Loading' : 'Unavailable')}</li></ul><p>Telemetry connectivity and sensor readings are unavailable until IoT integration is implemented.</p><div className="fg-quick-actions"><Link to="/admin/donations">Donations</Link><Link to="/admin/requests">Requests</Link><Link to="/admin/deliveries">Deliveries</Link><Link to="/admin/devices">Devices</Link></div></DashboardPanel></div>
    <div className="fg-dashboard-columns"><DashboardPanel title="Recent donations" to="/admin/donations">{query.isPending ? <Skeleton label="Loading recent donations" /> : data?.recentDonations.length ? <ul className="fg-record-list">{data.recentDonations.map(d => <li key={d.id}><Link to={`/admin/donations/${d.id}`}><strong>{d.category} · {d.quantity} {d.unit}</strong><small>{d.donorName || d.donorEmail} · {d.status} · {date(d.createdAt)}</small></Link></li>)}</ul> : <EmptyState title="No donations" />}</DashboardPanel>
      <DashboardPanel title="Recent deliveries" to="/admin/deliveries">{query.isPending ? <Skeleton label="Loading recent deliveries" /> : data?.recentDeliveries.length ? <ul className="fg-record-list">{data.recentDeliveries.map(d => <li key={d.id}><div><strong>{d.category} · {d.status}</strong><small>{d.orphanage || 'Recipient unavailable'} · {date(d.createdAt)}</small></div></li>)}</ul> : <EmptyState title="No deliveries" />}</DashboardPanel></div>
    <DashboardPanel title="Recent registrations" to="/admin/users">{query.isPending ? <Skeleton label="Loading recent users" /> : data?.recentUsers.length ? <ul className="fg-record-list">{data.recentUsers.map(u => <li key={u.id}><Link to={`/admin/users/${u.id}`}><strong>{u.displayName || u.email}</strong><small>{u.role} · {date(u.createdAt)}</small></Link></li>)}</ul> : <EmptyState title="No registrations" />}</DashboardPanel>
  </div>;
}
