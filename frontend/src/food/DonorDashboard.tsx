import { CategoryAnalytics } from '../dashboard/CategoryAnalytics';
import { DashboardDeliveryTracking } from '../deliveries/DeliverySummary';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Box,
  CalendarCheck2,
  ClipboardList,
  HandHeart,
  Leaf,
  PackageCheck,
  PlusCircle,
  Sprout,
  Truck,
  Users,
  Utensils,
} from 'lucide-react';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { CountBarChart } from '../dashboard/Charts';
import { foodAssets } from '../dashboard/assets/foodAssets';
import { allDonations } from '../dashboard/data';
import { DashboardPanel, StatCard, WelcomeBanner } from '../dashboard/Widgets';
import { amount, foodApi, foodKeys, label } from './api';
import { LotCard } from './Lists';
import { usableData } from '../lib/query-client';


export function DonorDashboard() {
  const summary = useQuery({
    queryKey: foodKeys.summary,
    queryFn: foodApi.summary,
  });
  const donations = useQuery({
    queryKey: [...foodKeys.list('donor', {}), 'preview'],
    queryFn: () => foodApi.list({}),
  });
  const allFood = useQuery({
    queryKey: [...foodKeys.root, 'dashboard-all'],
    queryFn: allDonations,
  });

  const donationsData = usableData(donations);
  const categories = usableData(allFood);
  const recentRows = donationsData?.data.slice(0, 3) ?? [];

  const totals = usableData(summary);
  const lots = (status: string) =>
    totals
      ?.filter((row) => row.status === status)
      .reduce((sum, row) => sum + row.lots, 0);
  const totalPosted = totals?.reduce((sum, row) => sum + row.lots, 0);

  return (
    <div className="fg-dashboard-page fg-donor-layout">
      {summary.isError && totals && <ErrorState message="Donation totals could not refresh; showing previous results." retry={() => summary.refetch()} />}
      {donations.isError && donationsData && <ErrorState message="Donations could not refresh; showing previous results." retry={() => donations.refetch()} />}
      {allFood.isError && categories && <ErrorState message="Food types could not refresh; showing previous results." retry={() => allFood.refetch()} />}
      <div className="fg-donor-banner">
        <WelcomeBanner
          role="DONOR"
          action={{ label: 'Donate Food', to: '/donor/create-donation' }}
        />
      </div>

      <div className="fg-donor-kpis">
        <div className="fg-metric-grid">
          <StatCard
            label="Donations posted"
            value={totalPosted}
            icon={HandHeart}
            tone="green"
            accentImage={foodAssets.cooked}
            loading={summary.isPending}
            error={summary.isError && !totals}
          />
          <StatCard
            label="Available donations"
            value={lots('AVAILABLE')}
            icon={Box}
            tone="lime"
            accentImage={foodAssets.other}
            loading={summary.isPending}
            error={summary.isError && !totals}
          />
          <StatCard
            label="Reserved donations"
            value={lots('RESERVED')}
            icon={CalendarCheck2}
            tone="orange"
            loading={summary.isPending}
            error={summary.isError && !totals}
          />
          <StatCard
            label="Distributed donations"
            value={lots('DISTRIBUTED')}
            icon={PackageCheck}
            tone="rose"
            loading={summary.isPending}
            error={summary.isError && !totals}
          />
        </div>
      </div>

      <section
        className="fg-donor-quick-mobile"
        aria-label="Quick donation actions"
      >
        <div className="fg-quick-actions">
          <Link to="/donor/create-donation">
            <PlusCircle size={16} aria-hidden="true" />
            <span>Donate Food</span>
          </Link>
          <Link to="/donor/requests">
            <ClipboardList size={16} aria-hidden="true" />
            <span>Requests</span>
          </Link>
          <Link to="/donor/donations">
            <Box size={16} aria-hidden="true" />
            <span>My Donations</span>
          </Link>
          <Link to="/donor/deliveries">
            <Truck size={16} aria-hidden="true" />
            <span>Track Deliveries</span>
          </Link>
        </div>
      </section>

      <div className="fg-donor-analytics fg-dashboard-grid">
        <div className="fg-span-8">
          <DashboardPanel
            title="Donation overview"
            subtitle="Donations by current status"
            icon={Leaf}
            badge="All donations"
          >
            {summary.isPending ? (
              <Skeleton label="Loading donation chart" />
            ) : !totals ? (
              <ErrorState
                message="Donation chart unavailable"
                retry={() => summary.refetch()}
              />
            ) : (
              <div className="fg-chart-with-accent">
                <CountBarChart
                  showLabels
                  data={[
                    'AVAILABLE',
                    'RESERVED',
                    'IN_DELIVERY',
                    'DISTRIBUTED',
                  ].map((status) => ({
                    name: label(status),
                    count: lots(status) ?? 0,
                  }))}
                />
                <img
                  src={foodAssets.other}
                  alt=""
                  aria-hidden="true"
                  className="fg-chart-food-accent"
                  loading="lazy"
                />
              </div>
            )}
          </DashboardPanel>
        </div>

        <div className="fg-span-4">
          <DashboardPanel
            title="Your impact"
            subtitle="Confirming donation outcomes"
            icon={Sprout}
            className="fg-impact-panel"
          >
            {summary.isPending ? (
              <Skeleton label="Loading impact" />
            ) : !totals ? (
              <ErrorState
                message="Impact unavailable"
                retry={() => summary.refetch()}
              />
            ) : (
              <div className="fg-impact-card-body">
                <div className="fg-impact-stats">
                  <div className="fg-impact-pill fg-impact-pill--green">
                    <span className="fg-impact-pill-icon" aria-hidden="true">
                      <Utensils size={18} />
                    </span>
                    <div>
                      <strong>{lots('DISTRIBUTED') ?? 0}</strong>
                      <span>Distributed donations</span>
                    </div>
                  </div>
                  <div className="fg-impact-pill fg-impact-pill--saffron">
                    <span className="fg-impact-pill-icon" aria-hidden="true">
                      <Users size={18} />
                    </span>
                    <div>
                      <strong>{lots('RESERVED') ?? 0}</strong>
                      <span>Reserved donations</span>
                    </div>
                  </div>
                </div>
                <div className="fg-impact-photo-wrap" aria-hidden="true">
                  <img
                    src={foodAssets.impactMeal}
                    alt=""
                    className="fg-impact-photo"
                    loading="lazy"
                  />
                </div>
              </div>
            )}
          </DashboardPanel>
        </div>
      </div>

      <div className="fg-donor-recent">
        <DashboardPanel
          title="Recent donations"
          icon={Box}
          to="/donor/donations"
        >
          {donations.isPending ? (
            <Skeleton label="Loading donations" />
          ) : !donationsData ? (
            <ErrorState
              message="Donations unavailable"
              retry={() => donations.refetch()}
            />
          ) : recentRows.length ? (
            <div className="food-grid food-recent-grid">
              {recentRows.map((lot) => (
                <LotCard
                  key={lot.id}
                  lot={lot}
                  role="donor"
                />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No donations yet"
              description="Your first food donation will appear here."
            />
          )}
        </DashboardPanel>
      </div>

      <div className="fg-donor-categories">
        <DashboardPanel title="Food types donated">
          {allFood.isPending ? (
            <Skeleton label="Loading food types" />
          ) : !categories ? (
            <ErrorState
              message="Food types unavailable"
              retry={() => allFood.refetch()}
            />
          ) : (
            <CategoryAnalytics rows={categories} />
          )}
        </DashboardPanel>
      </div>

      <div className="fg-donor-deliveries fg-dashboard-columns fg-tracking-row">
        <DashboardPanel title="Delivery tracking" to="/donor/deliveries">
          <DashboardDeliveryTracking role="donor" />
        </DashboardPanel>

        <DashboardPanel title="Donation totals by status and unit">
          {summary.isPending ? (
            <Skeleton label="Loading donation totals" />
          ) : !totals ? (
            <ErrorState
              message="Totals unavailable"
              retry={() => summary.refetch()}
            />
          ) : totals?.length ? (
            <ul className="fg-record-list">
              {totals.map((row) => (
                <li key={row.status + row.unit}>
                  <div>
                    <strong>
                      {label(row.status)} ·{' '}
                      {row.unit === 'KG' ? 'Kilograms' : 'Servings'}
                    </strong>
                    <small>{row.lots} donations</small>
                  </div>
                  <b>{amount(row.quantity, row.unit)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No totals yet" />
          )}
        </DashboardPanel>
      </div>
    </div>
  );
}
