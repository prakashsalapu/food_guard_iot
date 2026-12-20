import { CategoryAnalytics } from '../dashboard/CategoryAnalytics';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ExpiryCountdown } from './ExpiryCountdown';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Box, ClipboardList, HandHeart, PackageCheck, Truck } from 'lucide-react';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { DashboardPanel, StatCard, WelcomeBanner } from '../dashboard/Widgets';
import { CountBarChart } from '../dashboard/Charts';
import { allDeliveries, allDonations, dashboardSummaryKey } from '../dashboard/data';
import { amount, foodApi, foodKeys, label, localTime } from './api';
import { DashboardDeliveryTracking } from '../deliveries/DeliverySummary';
import { DonorDashboard } from './DonorDashboard';
import { deliveryApi } from '../volunteer/api';
import type { Workspace } from './Lists';
import { listRequirements, requirementKey } from './Requirements';
import { usableData } from '../lib/query-client';

export function FoodDashboard({ role }: { role: Workspace }) {
  if (role === 'donor') return <DonorDashboard />;
  return <OrphanageDashboard />;
}

function OrphanageDashboard() {
  const role: Workspace = 'orphanage';
  const donor = false;
  const requirementsEnabled = import.meta.env.VITE_FOOD_REQUIREMENTS_ENABLED === 'true';
  const summary = useQuery({ queryKey: foodKeys.summary, queryFn: foodApi.summary, enabled: donor });
  const donations = useQuery({ queryKey: [...foodKeys.list('donor', {}), 'preview'], queryFn: () => foodApi.list({}), enabled: donor });
  const requests = useQuery({ queryKey: [...foodKeys.requests('orphanage', {}), 'preview'], queryFn: () => foodApi.requests({}), enabled: !donor && !requirementsEnabled });
  const requirements = useQuery({ queryKey: [...requirementKey, 'orphanage'], queryFn: listRequirements, enabled: requirementsEnabled });
  const nearby = useQuery({ queryKey: [...foodKeys.list('orphanage', {}), 'preview'], queryFn: () => foodApi.list({}), enabled: !donor });

  const allFood = useQuery({ queryKey: [...foodKeys.root, 'dashboard-all'], queryFn: allDonations, enabled: donor });
  const metrics = useQuery({ queryKey: dashboardSummaryKey, queryFn: deliveryApi.summary });
  const allHistoryRows = useQuery({ queryKey: ['private', role, 'dashboard-history'], queryFn: () => allDeliveries('history'), enabled: !donor });
  const totals = summary.data;
  const lots = (status: string) => totals?.filter((row) => row.status === status).reduce((sum, row) => sum + row.lots, 0);
  const metricsData = usableData(metrics);
  const nearbyData = usableData(nearby);
  const historyData = usableData(allHistoryRows);
  const requestsData = usableData(requests);
  const requirementsData = usableData(requirements);
  const requestRows = requestsData?.data ?? [];
  return <div className="fg-dashboard-page fg-orphanage-dashboard">
    <WelcomeBanner role={donor ? 'DONOR' : 'ORPHANAGE'} action={donor ? { label: 'Donate food', to: '/donor/create-donation' } : { label: 'Discover food', to: '/orphanage/nearby' }} />
    {metrics.isError && metricsData && <ErrorState message="Delivery totals could not refresh; showing previous results." retry={() => metrics.refetch()} />}
    {nearby.isError && nearbyData && <ErrorState message="Nearby food could not refresh; showing previous results." retry={() => nearby.refetch()} />}
    {allHistoryRows.isError && historyData && <ErrorState message="Received donations could not refresh; showing previous results." retry={() => allHistoryRows.refetch()} />}
    {requests.isError && requestsData && <ErrorState message="Requests could not refresh; showing previous results." retry={() => requests.refetch()} />}
    {requirements.isError && requirementsData && <ErrorState message="Requests could not refresh; showing previous results." retry={() => requirements.refetch()} />}
    <div className="fg-metric-grid">
      {donor ? <>
        <StatCard label="Donations posted" value={totals?.reduce((sum, row) => sum + row.lots, 0)} icon={HandHeart} loading={summary.isPending} error={summary.isError} />
        <StatCard label="Available donations" value={lots('AVAILABLE')} icon={Box} tone="lime" loading={summary.isPending} error={summary.isError} />
        <StatCard label="Reserved donations" value={lots('RESERVED')} icon={ClipboardList} tone="orange" loading={summary.isPending} error={summary.isError} />
        <StatCard label="Distributed donations" value={lots('DISTRIBUTED')} icon={PackageCheck} tone="rose" loading={summary.isPending} error={summary.isError} />
      </> : <>
        <StatCard to="/orphanage/requests" label="Active requests" value={requirementsEnabled ? requirementsData?.filter(row => ['PENDING', 'ACCEPTED', 'IN_PROGRESS'].includes(row.status)).length : metricsData?.activeRequests} icon={ClipboardList} loading={requirementsEnabled ? requirements.isPending : metrics.isPending} error={requirementsEnabled ? requirements.isError && !requirementsData : metrics.isError && !metricsData} />
        <StatCard to="/orphanage/nearby" label="Nearby donations shown" value={nearbyData?.data.length} icon={Box} tone="lime" loading={nearby.isPending} error={nearby.isError && !nearbyData} detail={nearbyData?.nextCursor ? 'More on discovery page' : undefined} />
        <StatCard to="/orphanage/deliveries" label="Incoming deliveries" value={metricsData?.active} icon={Truck} tone="orange" loading={metrics.isPending} error={metrics.isError && !metricsData} />
        <StatCard to="/orphanage/history" label="Received donations" value={metricsData?.completed} icon={PackageCheck} tone="rose" loading={metrics.isPending} error={metrics.isError && !metricsData} />
      </>}
    </div>
    {donor ? <div className="fg-dashboard-grid">
      <div className="fg-span-8"><DashboardPanel title="Donation overview">
        <p className="fg-panel-note">Donations by current status</p>
        {summary.isPending ? <Skeleton label="Loading donation chart" /> : summary.isError ? <ErrorState message="Donation chart unavailable" retry={() => summary.refetch()} /> : <CountBarChart data={['AVAILABLE', 'RESERVED', 'IN_DELIVERY', 'DISTRIBUTED'].map((status) => ({ name: label(status), count: lots(status) ?? 0 }))} />}
      </DashboardPanel></div>
      <div className="fg-span-4"><DashboardPanel title="Your impact">
        <p className="fg-panel-note">Confirmed donation outcomes</p>
        {summary.isPending ? <Skeleton label="Loading impact" /> : summary.isError ? <ErrorState message="Impact unavailable" retry={() => summary.refetch()} /> : <div className="fg-impact"><strong>{lots('DISTRIBUTED') ?? 0}</strong><span>Distributed donations</span><strong>{lots('RESERVED') ?? 0}</strong><span>Reserved donations</span></div>}
      </DashboardPanel></div>
      <div className="fg-span-12"><DashboardPanel title="Food types donated">
        {allFood.isPending ? <Skeleton label="Loading food types" /> : allFood.isError ? <ErrorState message="Food types unavailable" retry={() => allFood.refetch()} /> : <CategoryAnalytics rows={allFood.data} />}
      </DashboardPanel></div>
    </div> : <div className="fg-dashboard-grid">
      <div className="fg-span-6"><DashboardPanel title="Received donations" icon={PackageCheck} subtitle="Recent food donations for your orphanage" to="/orphanage/history">
        {allHistoryRows.isPending ? <Skeleton label="Loading received donations" /> : !historyData ? <ErrorState message="Received donations unavailable" retry={() => allHistoryRows.refetch()} /> : historyData.filter((row) => row.status === 'DELIVERED').length ? <ul className="fg-record-list">{historyData.filter((row) => row.status === 'DELIVERED').slice(0, 5).map((row) => <li key={row.id}><div><strong>{label(row.category)} · {amount(row.quantity, row.unit)}</strong><small>Delivered</small></div><Link to={`/orphanage/deliveries/${row.id}`}>Details</Link></li>)}</ul> : <EmptyState title="No received donations" description="Completed deliveries will appear here." />}
      </DashboardPanel></div>
      <div className="fg-span-6"><DashboardPanel title="Food category insights" icon={Box} subtitle="Types of food received">
        {metrics.isPending ? <Skeleton label="Loading category insights" /> : !metricsData ? <ErrorState message="Insights unavailable" retry={() => metrics.refetch()} /> : <CategoryAnalytics rows={metricsData.categories} />}
      </DashboardPanel></div>
    </div>}
    <div className="fg-dashboard-columns">
      {donor ? <>
        <DashboardPanel title="Recent donations" to="/donor/donations">
          {donations.isPending ? <Skeleton label="Loading donations" /> : donations.isError ? <ErrorState message="Donations unavailable" retry={() => donations.refetch()} /> : donations.data.data.length ? <ul className="fg-record-list">{donations.data.data.slice(0, 5).map((food) => <li key={food.id}><div><strong>{food.description}</strong><small>{label(food.category)} · {amount(food.quantity, food.unit)} · <StatusBadge status={food.status} /></small></div><Link to={`/donor/donations/${food.id}`}>View details</Link></li>)}</ul> : <EmptyState title="No donations yet" description="Your first food donation will appear here." />}
        </DashboardPanel>
        <DashboardPanel title="Donation totals by status and unit">
          {summary.isPending ? <Skeleton label="Loading donation totals" /> : summary.isError ? <ErrorState message="Totals unavailable" retry={() => summary.refetch()} /> : totals?.length ? <ul className="fg-record-list">{totals.map((row) => <li key={row.status + row.unit}><div><strong><StatusBadge status={row.status} /> · {row.unit === 'KG' ? 'Kilograms' : 'Servings'}</strong><small>{row.lots} donations</small></div><b>{amount(row.quantity, row.unit)}</b></li>)}</ul> : <EmptyState title="No totals yet" />}
        </DashboardPanel>
      </> : <>
        <DashboardPanel title="Food requests" icon={ClipboardList} subtitle="Your food requirements and requests" to="/orphanage/requests">
          {requirementsEnabled ? requirements.isPending ? <Skeleton label="Loading requests" /> : !requirementsData ? <ErrorState message="Requests unavailable" retry={() => requirements.refetch()} /> : requirementsData.length ? <ul className="fg-record-list">{requirementsData.slice(0, 5).map(row => <li key={row.id}><div><strong>{label(row.category)} · {amount(row.quantity, row.unit)}</strong><small><StatusBadge status={row.status} /> · {localTime(row.createdAt)}</small></div><Link to={`/orphanage/requests?requirement=${encodeURIComponent(row.id)}`}>View request</Link></li>)}</ul> : <EmptyState title="No requests yet" description="Create a food request to let nearby donors know what you need." /> : requests.isPending ? <Skeleton label="Loading requests" /> : !requestsData ? <ErrorState message="Requests unavailable" retry={() => requests.refetch()} /> : requestRows.length ? <ul className="fg-record-list">{requestRows.slice(0, 5).map((row) => <li key={row.id}><div><strong>{amount(row.quantity, row.unit)}</strong><small><StatusBadge status={row.status} /> · {localTime(row.createdAt)}</small></div><Link to={`/orphanage/requests/${row.id}`}>View request</Link></li>)}</ul> : <EmptyState title="No requests yet" description="Explore eligible food nearby to request food." />}
        </DashboardPanel>
      </>}
    </div>
    <div className="fg-dashboard-columns fg-tracking-row">
      <DashboardPanel title={donor ? 'Delivery tracking' : 'Incoming deliveries'} to={`/${role}/deliveries`}>
        <DashboardDeliveryTracking role={role} />
      </DashboardPanel>
      <DashboardPanel title={donor ? 'Quick actions' : 'Nearby food'} to={donor ? undefined : '/orphanage/nearby'}>
        {donor ? <div className="fg-quick-actions"><Link to="/donor/create-donation">Donate Food Now</Link><Link to="/donor/donations">View My Donations</Link><Link to="/donor/requests">View Requests</Link><Link to="/donor/deliveries">Track Deliveries</Link></div> : nearby.isPending ? <Skeleton label="Loading nearby food" /> : !nearbyData ? <ErrorState message="Nearby food unavailable" retry={() => nearby.refetch()} /> : nearbyData.data.length ? <ul className="fg-record-list">{nearbyData.data.slice(0, 4).map((row) => <li key={row.id}><div><strong>{row.description}</strong><small>{amount(row.quantity, row.unit)} · Use by {localTime(row.useBy)} · <ExpiryCountdown useBy={row.useBy} /></small></div><Link to={`/orphanage/donations/${row.id}`}>View food</Link></li>)}</ul> : <EmptyState title="No eligible food nearby" description="Please return later for new donations." />}
      </DashboardPanel>
    </div>
    {!donor && <DashboardPanel title="Quick actions"><div className="fg-quick-actions"><Link to="/orphanage/nearby">Discover Food</Link><Link to="/orphanage/requests">View My Requests</Link><Link to="/orphanage/deliveries">Track Deliveries</Link><Link to="/orphanage/history">View Received Donations</Link></div></DashboardPanel>}
  </div>;
}
