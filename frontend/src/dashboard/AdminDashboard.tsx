import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Box, CircleAlert, HandHeart, PackageCheck, Truck, Users, UserRoundX } from 'lucide-react';
import { apiError } from '../auth/api';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { CategoryDonutChart, CountBarChart } from './Charts';
import { adminApi } from './adminApi';
import { NoFoodPhoto, PrivatePhoto } from '../food/shared';
import '../food/food-display.css';
import { amount, label } from '../food/api';
import { StatusBadge } from '../components/ui/StatusBadge';
import { DashboardPanel, StatCard, WelcomeBanner } from './Widgets';
import { usableData } from '../lib/query-client';

const date = (value: string) => new Date(value).toLocaleDateString();
type RecentFood = { id: string; description: string; category: string; quantity: string; unit: string; photoId: string | null; status: string };
function RecentFoodTable({ items, kind }: { items: RecentFood[]; kind: 'donations' | 'deliveries' }) {
  return <table className="fg-admin-recent-table">
    <thead><tr><th scope="col">Food</th><th scope="col">Quantity</th><th scope="col">Status</th><th scope="col"><span className="fg-admin-sr-only">Details</span></th></tr></thead>
    <tbody>{items.slice(0, 5).map(item => <tr key={item.id}>
      <td data-label="Food"><div className="fg-admin-food-identity"><div className="fg-admin-food-thumb">{item.photoId ? <PrivatePhoto id={item.photoId} width={160} allowRetry={false} /> : <NoFoodPhoto />}</div><div className="fg-admin-food-name"><strong>{item.description || 'Food donation'}</strong><small>{label(item.category)}</small></div></div></td>
      <td data-label="Quantity">{amount(item.quantity, item.unit)}</td>
      <td data-label="Status"><StatusBadge status={item.status} /></td>
      <td><Link className="fg-admin-details-link" to={`/admin/${kind}/${item.id}`}>View details <ArrowUpRight size={14} aria-hidden="true" /></Link></td>
    </tr>)}</tbody>
  </table>;
}
export function AdminDashboard() {
  const query = useQuery({ queryKey: ['private', 'admin-overview'], queryFn: adminApi.overview });
  const data = usableData(query);
  const t = data?.totals;
  const cards = [
    ['Registered users', t?.users, Users, '/admin/users'], ['Donors', t?.donors, HandHeart, '/admin/users?role=DONOR'], ['Volunteers', t?.volunteers, Users, '/admin/users?role=VOLUNTEER'], ['Orphanages', t?.orphanages, Users, '/admin/users?role=ORPHANAGE'],
    ['Food donations', t?.donations, Box, '/admin/donations'], ['Available', t?.availableDonations, PackageCheck, '/admin/donations?status=AVAILABLE'], ['Reserved', t?.reservedDonations, Box, '/admin/donations?status=RESERVED'],
    ['Active deliveries', t?.activeDeliveries, Truck, '/admin/deliveries?status=ACTIVE'], ['Completed', t?.completedDeliveries, PackageCheck, '/admin/deliveries?status=DELIVERED'], ['Cancelled or rejected', t?.cancelledOrRejectedDeliveries, UserRoundX, '/admin/deliveries?status=CANCELLED_OR_REJECTED'],
  ] as const;
  return <div className="fg-dashboard-page fg-admin-dashboard"><WelcomeBanner role="ADMIN" action={{ label: 'Manage accounts', to: '/admin/users' }} />
    {query.isError && <ErrorState message={apiError(query.error).message} retry={() => query.refetch()} />}
    <div className="fg-metric-grid">{cards.map(([label, value, Icon, to]) => <Link className="fg-admin-kpi-link" key={label} to={to} aria-label={`View ${label}`}><StatCard label={label} value={value} icon={Icon} loading={query.isPending} error={query.isError && !data} /><ArrowUpRight className="fg-admin-kpi-arrow" size={17} aria-hidden="true" /></Link>)}</div>
    <DashboardPanel title="Quick actions"><div className="fg-quick-actions"><Link to="/admin/users">Manage users</Link><Link to="/admin/donations">Review donations</Link><Link to="/admin/requests">Review requests</Link><Link to="/admin/deliveries">Track deliveries</Link></div></DashboardPanel>
    <div className="fg-dashboard-columns"><DashboardPanel title="Donation activity" icon={Box} subtitle="Donations by month">{query.isPending ? <Skeleton label="Loading donation activity" /> : data && <CountBarChart data={data.months.map(m => ({ name: m.month, count: m.donations }))} />}</DashboardPanel>
      <DashboardPanel title="Completed deliveries by month" icon={Truck}>{query.isPending ? <Skeleton label="Loading delivery activity" /> : data && <CountBarChart data={data.months.map(m => ({ name: m.month, count: m.deliveries }))} color="#f97316" />}</DashboardPanel></div>
    <div className="fg-dashboard-columns"><DashboardPanel title="User distribution" icon={Users}>{query.isPending ? <Skeleton label="Loading user distribution" /> : data && <CategoryDonutChart data={data.distribution} unit="Users" />}</DashboardPanel>
      <DashboardPanel title="Operational status" icon={CircleAlert}><ul className="fg-admin-operational"><li><span><CircleAlert size={18} /> Open alerts</span><strong>{t?.openAlerts ?? (query.isPending ? 'Loading' : 'Unavailable')}</strong></li><li><span><PackageCheck size={18} /> Enabled devices</span><strong>{t?.enabledDevices ?? (query.isPending ? 'Loading' : 'Unavailable')}</strong></li></ul><p className="fg-admin-operational-note">Live sensor readings require connected hardware. Review device assignments and alerts in monitoring.</p><div className="fg-quick-actions"><Link to="/admin/donations">Donations</Link><Link to="/admin/requests">Requests</Link><Link to="/admin/deliveries">Deliveries</Link><Link to="/admin/devices">Devices</Link></div></DashboardPanel></div>
    <div className="fg-dashboard-columns fg-admin-recent-sections"><DashboardPanel title="Recent donations" icon={Box} to="/admin/donations">{query.isPending ? <Skeleton label="Loading recent donations" /> : !data ? null : data.recentDonations.length ? <RecentFoodTable items={data.recentDonations} kind="donations" /> : <EmptyState title="No donations" />}</DashboardPanel>
      <DashboardPanel title="Recent deliveries" icon={Truck} to="/admin/deliveries">{query.isPending ? <Skeleton label="Loading recent deliveries" /> : !data ? null : data.recentDeliveries.length ? <RecentFoodTable items={data.recentDeliveries} kind="deliveries" /> : <EmptyState title="No deliveries" />}</DashboardPanel></div>
    <DashboardPanel title="Recent registrations" icon={Users} to="/admin/users">{query.isPending ? <Skeleton label="Loading recent users" /> : !data ? null : data.recentUsers.length ? <ul className="fg-admin-registrations">{data.recentUsers.slice(0, 5).map(u => <li key={u.id}><Link to={`/admin/users/${u.id}`}><span className="fg-admin-registration-avatar" aria-hidden="true">{(u.displayName || u.email).trim().charAt(0).toUpperCase()}</span><span className="fg-admin-registration-name">{u.displayName || u.email}<small>{label(u.role)}</small></span><time dateTime={u.createdAt}>{date(u.createdAt)}</time><ArrowUpRight size={16} aria-hidden="true" /></Link></li>)}</ul> : <EmptyState title="No registrations" />}</DashboardPanel>
  </div>;
}
