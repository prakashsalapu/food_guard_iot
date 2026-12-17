import { ExpiryCountdown } from './ExpiryCountdown';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Box, ClipboardList, HandHeart, PackageCheck, Truck } from 'lucide-react';
import { authApi } from '../auth/api';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { DashboardPanel, StatCard, WelcomeBanner } from '../dashboard/Widgets';
import { CategoryDonutChart, CountBarChart } from '../dashboard/Charts';
import { allDeliveries, allDonations, allRequests } from '../dashboard/data';
import { amount, categories, foodApi, foodKeys, label, localTime } from './api';
import { deliveryApi, keys } from '../volunteer/api';
import { DeliveryProgress } from '../deliveries/Enhancements';
import { DemoRecipientDashboard } from '../deliveries/Participant';
import { DonorDashboard } from './DonorDashboard';
import type { Workspace } from './Lists';

const active = { view: 'active' } as const;
export function FoodDashboard({ role }: { role: Workspace }) {
  if (role === 'donor') return <DonorDashboard />;
  return <OrphanageDashboard />;
}

function OrphanageDashboard() {
  const role: Workspace = 'orphanage';
  const donor = false;
  const summary = useQuery({ queryKey: foodKeys.summary, queryFn: foodApi.summary, enabled: donor });
  const donations = useQuery({ queryKey: [...foodKeys.list('donor', {}), 'preview'], queryFn: () => foodApi.list({}), enabled: donor });
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile, enabled: !donor });
  const requests = useQuery({ queryKey: [...foodKeys.requests('orphanage', {}), 'preview'], queryFn: () => foodApi.requests({}), enabled: !donor });
  const nearby = useQuery({ queryKey: [...foodKeys.list('orphanage', {}), 'preview'], queryFn: () => foodApi.list({}), enabled: !donor });
  const deliveries = useQuery({ queryKey: [...keys.list(active), role], queryFn: () => deliveryApi.list(active), refetchInterval: 15000 });
  const allFood = useQuery({ queryKey: [...foodKeys.root, 'dashboard-all'], queryFn: allDonations, enabled: donor });
  const allRequestRows = useQuery({ queryKey: [...foodKeys.root, 'dashboard-requests'], queryFn: allRequests, enabled: !donor });
  const allActiveRows = useQuery({ queryKey: ['private', role, 'dashboard-active'], queryFn: () => allDeliveries('active') });
  const allHistoryRows = useQuery({ queryKey: ['private', role, 'dashboard-history'], queryFn: () => allDeliveries('history'), enabled: !donor });
  const totals = summary.data;
  const lots = (status: string) => totals?.filter((row) => row.status === status).reduce((sum, row) => sum + row.lots, 0);
  const requestRows = requests.data?.data ?? [];
  const deliveryRows = deliveries.data?.data ?? [];
  return <div className="fg-dashboard-page">
    <WelcomeBanner role={donor ? 'DONOR' : 'ORPHANAGE'} action={donor ? { label: 'Donate food', to: '/donor/create-donation' } : { label: 'Discover food', to: '/orphanage/nearby' }} />
    {profile.data && !profile.data.capacities.some(c => Number(c.maximum) > Number(c.reserved)) && <DashboardPanel title="Receiving capacity"><p>Set receiving capacity to discover food and receive nearby donation notifications.</p><Link to="/account/profile/edit">Set receiving capacity</Link></DashboardPanel>}
    <div className="fg-metric-grid">
      {donor ? <>
        <StatCard label="Donations posted" value={totals?.reduce((sum, row) => sum + row.lots, 0)} icon={HandHeart} loading={summary.isPending} error={summary.isError} />
        <StatCard label="Available lots" value={lots('AVAILABLE')} icon={Box} tone="lime" loading={summary.isPending} error={summary.isError} />
        <StatCard label="Reserved lots" value={lots('RESERVED')} icon={ClipboardList} tone="orange" loading={summary.isPending} error={summary.isError} />
        <StatCard label="Distributed lots" value={lots('DISTRIBUTED')} icon={PackageCheck} tone="rose" loading={summary.isPending} error={summary.isError} />
      </> : <>
        <StatCard label="Active requests" value={allRequestRows.data?.filter((row) => row.status === 'ACCEPTED' && !['DISTRIBUTED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(row.donationStatus)).length} icon={ClipboardList} loading={allRequestRows.isPending} error={allRequestRows.isError} />
        <StatCard label="Nearby lots shown" value={nearby.data?.data.length} icon={Box} tone="lime" loading={nearby.isPending} error={nearby.isError} detail={nearby.data?.nextCursor ? 'More on discovery page' : undefined} />
        <StatCard label="Incoming deliveries" value={allActiveRows.data?.length} icon={Truck} tone="orange" loading={allActiveRows.isPending} error={allActiveRows.isError} />
        <StatCard label="Received donations" value={allHistoryRows.data?.filter((row) => row.status === 'DELIVERED').length} icon={PackageCheck} tone="rose" loading={allHistoryRows.isPending} error={allHistoryRows.isError} />
      </>}
    </div>
    {donor ? <div className="fg-dashboard-grid">
      <div className="fg-span-8"><DashboardPanel title="Donation overview">
        <p className="fg-panel-note">Posted lots by current status</p>
        {summary.isPending ? <Skeleton label="Loading donation chart" /> : summary.isError ? <ErrorState message="Donation chart unavailable" retry={() => void summary.refetch()} /> : <CountBarChart data={['AVAILABLE', 'RESERVED', 'IN_DELIVERY', 'DISTRIBUTED'].map((status) => ({ name: label(status), count: lots(status) ?? 0 }))} />}
      </DashboardPanel></div>
      <div className="fg-span-4"><DashboardPanel title="Your impact">
        <p className="fg-panel-note">Confirmed lot outcomes</p>
        {summary.isPending ? <Skeleton label="Loading impact" /> : summary.isError ? <ErrorState message="Impact unavailable" retry={() => void summary.refetch()} /> : <div className="fg-impact"><strong>{lots('DISTRIBUTED') ?? 0}</strong><span>Distributed lots</span><strong>{lots('RESERVED') ?? 0}</strong><span>Reserved lots</span></div>}
      </DashboardPanel></div>
      <div className="fg-span-12"><DashboardPanel title="Food types donated">
        {allFood.isPending ? <Skeleton label="Loading food types" /> : allFood.isError ? <ErrorState message="Food types unavailable" retry={() => void allFood.refetch()} /> : <div className="fg-category-grid">{categories.map((category) => <div className="fg-category" key={category}><span className={`fg-food-art fg-food-art--${category.toLowerCase()}`} aria-hidden="true" /><strong>{category === 'COOKED' ? 'Cooked meals' : category === 'BAKERY' ? 'Bakery products' : category === 'PRODUCE' ? 'Fresh produce' : label(category)}</strong><small>{allFood.data.filter((row) => row.category === category).length} lots</small></div>)}</div>}
      </DashboardPanel></div>
    </div> : <div className="fg-dashboard-grid">
      <div className="fg-span-6"><DashboardPanel title="Received donations" icon={PackageCheck} subtitle="Recent food donations for your orphanage" to="/orphanage/received">
        {allHistoryRows.isPending ? <Skeleton label="Loading received donations" /> : allHistoryRows.isError ? <ErrorState message="Received donations unavailable" retry={() => void allHistoryRows.refetch()} /> : allHistoryRows.data.filter((row) => row.status === 'DELIVERED').length ? <ul className="fg-record-list">{allHistoryRows.data.filter((row) => row.status === 'DELIVERED').slice(0, 5).map((row) => <li key={row.id}><div><strong>{label(row.category)} · {amount(row.quantity, row.unit)}</strong><small>Delivered</small></div><Link to={`/orphanage/deliveries/${row.id}`}>Details</Link></li>)}</ul> : <EmptyState title="No received donations" description="Completed deliveries will appear here." />}
      </DashboardPanel></div>
      <div className="fg-span-6"><DashboardPanel title="Food category insights" icon={Box} subtitle="Types of food received">
        {allHistoryRows.isPending ? <Skeleton label="Loading category insights" /> : allHistoryRows.isError ? <ErrorState message="Insights unavailable" retry={() => void allHistoryRows.refetch()} /> : <CategoryDonutChart data={categories.map((category) => ({ name: label(category), count: allHistoryRows.data.filter((row) => row.status === 'DELIVERED' && row.category === category).length }))} />}
      </DashboardPanel></div>
    </div>}
    <div className="fg-dashboard-columns">
      {donor ? <>
        <DashboardPanel title="Recent donations" to="/donor/donations">
          {donations.isPending ? <Skeleton label="Loading donations" /> : donations.isError ? <ErrorState message="Donations unavailable" retry={() => void donations.refetch()} /> : donations.data.data.length ? <ul className="fg-record-list">{donations.data.data.slice(0, 5).map((food) => <li key={food.id}><div><strong>{food.description}</strong><small>{label(food.category)} · {amount(food.quantity, food.unit)} · {label(food.status)}</small></div><Link to={`/donor/donations/${food.id}`}>View details</Link></li>)}</ul> : <EmptyState title="No donations yet" description="Your first food donation will appear here." />}
        </DashboardPanel>
        <DashboardPanel title="Donation totals by status and unit">
          {summary.isPending ? <Skeleton label="Loading donation totals" /> : summary.isError ? <ErrorState message="Totals unavailable" retry={() => void summary.refetch()} /> : totals?.length ? <ul className="fg-record-list">{totals.map((row) => <li key={row.status + row.unit}><div><strong>{label(row.status)} · {row.unit === 'KG' ? 'Kilograms' : 'Servings'}</strong><small>{row.lots} lots</small></div><b>{amount(row.quantity, row.unit)}</b></li>)}</ul> : <EmptyState title="No totals yet" />}
        </DashboardPanel>
      </> : <>
        <DashboardPanel title="Food requests" icon={ClipboardList} subtitle="Your food requirements and requests" to="/orphanage/requests">
          {requests.isPending ? <Skeleton label="Loading requests" /> : requests.isError ? <ErrorState message="Requests unavailable" retry={() => void requests.refetch()} /> : requestRows.length ? <ul className="fg-record-list">{requestRows.slice(0, 5).map((row) => <li key={row.id}><div><strong>{amount(row.quantity, row.unit)}</strong><small>{label(row.donationStatus)} · {localTime(row.createdAt)}</small></div><Link to={`/orphanage/requests/${row.id}`}>View request</Link></li>)}</ul> : <EmptyState title="No requests yet" description="Explore eligible food nearby to request a full lot." />}
        </DashboardPanel>
        <DashboardPanel title="Receiving capacity" icon={HandHeart} subtitle="Current food acceptance capacity" to="/account/profile/edit" linkLabel="Edit capacity">
          {profile.isPending ? <Skeleton label="Loading capacity" /> : profile.isError ? <ErrorState message="Capacity unavailable" retry={() => void profile.refetch()} /> : profile.data.capacities.length ? <ul className="fg-record-list">{profile.data.capacities.map((row) => <li key={row.unit}><div><strong>{row.unit === 'KG' ? 'Kilograms' : 'Servings'}</strong><small>Reserved {amount(row.reserved, row.unit)}</small></div><b>Max {amount(row.maximum, row.unit)}</b></li>)}</ul> : <EmptyState title="Set receiving capacity" description="Add your capacity to discover eligible lots." />}
        </DashboardPanel>
      </>}
    </div>
    <div className="fg-dashboard-columns">
      <DashboardPanel title={donor ? 'Delivery tracking' : 'Incoming deliveries'} to={`/${role}/deliveries`}>
        {deliveries.isPending ? <Skeleton label="Loading deliveries" /> : deliveries.isError ? <ErrorState message="Deliveries unavailable" retry={() => void deliveries.refetch()} /> : deliveryRows.length ? <ul className="fg-record-list fg-incoming-deliveries">{deliveryRows.slice(0, 4).map((row) => <li key={row.id}><div className="fg-incoming-delivery-header"><div><strong>{label(row.category)} · {amount(row.quantity, row.unit)}</strong><small>{label(row.status)} · Use by {localTime(row.useBy)} · <ExpiryCountdown useBy={row.useBy} /></small></div><Link to={`/${role}/deliveries/${row.id}`}>Track</Link></div><DeliveryProgress delivery={row} />{!donor && row.status === 'IN_TRANSIT' && <DemoRecipientDashboard id={row.id} />}</li>)}</ul> : <EmptyState title="No active deliveries" description="Assigned deliveries will appear here." />}
      </DashboardPanel>
      <DashboardPanel title={donor ? 'Quick actions' : 'Nearby food'} to={donor ? undefined : '/orphanage/nearby'}>
        {donor ? <div className="fg-quick-actions"><Link to="/donor/create-donation">Donate Food Now</Link><Link to="/donor/donations">View My Donations</Link><Link to="/donor/requests">View Requests</Link><Link to="/donor/deliveries">Track Deliveries</Link></div> : nearby.isPending ? <Skeleton label="Loading nearby food" /> : nearby.isError ? <ErrorState message="Nearby food unavailable" retry={() => void nearby.refetch()} /> : nearby.data.data.length ? <ul className="fg-record-list">{nearby.data.data.slice(0, 4).map((row) => <li key={row.id}><div><strong>{row.description}</strong><small>{amount(row.quantity, row.unit)} · Use by {localTime(row.useBy)} ? <ExpiryCountdown useBy={row.useBy} /></small></div><Link to={`/orphanage/donations/${row.id}`}>View food</Link></li>)}</ul> : <EmptyState title="No eligible food nearby" description="Check your capacity and return later." />}
      </DashboardPanel>
    </div>
    {!donor && <DashboardPanel title="Quick actions"><div className="fg-quick-actions"><Link to="/orphanage/nearby">Discover Food</Link><Link to="/orphanage/requests">View My Requests</Link><Link to="/orphanage/deliveries">Track Deliveries</Link><Link to="/orphanage/received">View Received Donations</Link></div></DashboardPanel>}
  </div>;
}
