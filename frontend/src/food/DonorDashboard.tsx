import { ExpiryCountdown } from './ExpiryCountdown';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Box,
  CalendarCheck2,
  ChevronRight,
  ClipboardList,
  HandHeart,
  Leaf,
  MapPin,
  PackageCheck,
  PlusCircle,
  Sprout,
  Truck,
  Users,
  Utensils,
} from 'lucide-react';
import { authApi } from '../auth/api';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/foundation';
import { CountBarChart } from '../dashboard/Charts';
import {
  categoryFoodImage,
  foodAssets,
} from '../dashboard/assets/foodAssets';
import { allDonations } from '../dashboard/data';
import {
  DashboardPanel,
  StatCard,
  WelcomeBanner,
} from '../dashboard/Widgets';
import { deliveryApi, keys } from '../volunteer/api';
import {
  amount,
  categories,
  foodApi,
  foodKeys,
  label,
  localTime,
  shortDateTime,
  type Food,
} from './api';
import { useBlobUrl } from './shared';

const active = { view: 'active' } as const;

function statusClass(status: string): string {
  switch (status) {
    case 'AVAILABLE':
      return 'is-available';
    case 'RESERVED':
      return 'is-reserved';
    case 'IN_DELIVERY':
      return 'is-delivery';
    case 'DISTRIBUTED':
      return 'is-distributed';
    default:
      return 'is-closed';
  }
}

function DonationThumb({
  photoId,
  category,
  description,
}: {
  photoId?: string | null;
  category: string;
  description: string;
}) {
  const photo = useQuery({
    queryKey: ['private', 'food', 'photo', photoId],
    queryFn: () => foodApi.photo(photoId!),
    enabled: !!photoId,
    retry: false,
    gcTime: 0,
  });
  const blobUrl = useBlobUrl(photo.data);
  const src = blobUrl || categoryFoodImage(category);
  return (
    <img
      src={src}
      alt={blobUrl ? description : ''}
      className="fg-donation-thumb"
      loading="lazy"
    />
  );
}

function categoryTitle(category: (typeof categories)[number]): string {
  switch (category) {
    case 'COOKED':
      return 'Cooked meals';
    case 'BAKERY':
      return 'Bakery products';
    case 'PRODUCE':
      return 'Fresh produce';
    default:
      return 'Other food';
  }
}

export function DonorDashboard() {
  const summary = useQuery({
    queryKey: foodKeys.summary,
    queryFn: foodApi.summary,
  });
  const donations = useQuery({
    queryKey: [...foodKeys.list('donor', {}), 'preview'],
    queryFn: () => foodApi.list({}),
  });
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
  });
  const deliveries = useQuery({
    queryKey: [...keys.list(active), 'donor'],
    queryFn: () => deliveryApi.list(active),
    refetchInterval: 15000,
  });
  const allFood = useQuery({
    queryKey: [...foodKeys.root, 'dashboard-all'],
    queryFn: allDonations,
  });

  const recentRows = donations.data?.data.slice(0, 5) ?? [];

  const detailQueries = useQueries({
    queries: recentRows.map((lot) => ({
      queryKey: foodKeys.detail('donor', lot.id),
      queryFn: () => foodApi.detail(lot.id),
      enabled: ['AVAILABLE', 'RESERVED', 'IN_DELIVERY'].includes(lot.status),
      retry: false,
      staleTime: 60000,
    })),
  });

  const addressById = new Map<string, string>();
  recentRows.forEach((lot, index) => {
    const addr = detailQueries[index]?.data?.pickupAddress;
    if (addr) addressById.set(lot.id, addr);
  });

  const totals = summary.data;
  const lots = (status: string) =>
    totals
      ?.filter((row) => row.status === status)
      .reduce((sum, row) => sum + row.lots, 0);
  const totalPosted = totals?.reduce((sum, row) => sum + row.lots, 0);
  const deliveryRows = deliveries.data?.data ?? [];

  const lotLocation = (lot: Food) =>
    addressById.get(lot.id) ||
    lot.pickupAddress ||
    profile.data?.address ||
    label(lot.category);

  const lotDate = (lot: Food) =>
    shortDateTime(lot.createdAt ?? lot.preparedAt);

  return (
    <div className="fg-dashboard-page fg-donor-layout">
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
            error={summary.isError}
          />
          <StatCard
            label="Available lots"
            value={lots('AVAILABLE')}
            icon={Box}
            tone="lime"
            accentImage={foodAssets.other}
            loading={summary.isPending}
            error={summary.isError}
          />
          <StatCard
            label="Reserved lots"
            value={lots('RESERVED')}
            icon={CalendarCheck2}
            tone="orange"
            loading={summary.isPending}
            error={summary.isError}
          />
          <StatCard
            label="Distributed lots"
            value={lots('DISTRIBUTED')}
            icon={PackageCheck}
            tone="rose"
            loading={summary.isPending}
            error={summary.isError}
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
            subtitle="Posted lots by current status"
            icon={Leaf}
            badge="All posted lots"
          >
            {summary.isPending ? (
              <Skeleton label="Loading donation chart" />
            ) : summary.isError ? (
              <ErrorState
                message="Donation chart unavailable"
                retry={() => void summary.refetch()}
              />
            ) : (
              <div className="fg-chart-with-accent">
                <CountBarChart
                  showLabels
                  data={['AVAILABLE', 'RESERVED', 'IN_DELIVERY', 'DISTRIBUTED'].map(
                    (status) => ({
                      name: label(status),
                      count: lots(status) ?? 0,
                    }),
                  )}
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
            subtitle="Confirming lot outcomes"
            icon={Sprout}
            className="fg-impact-panel"
          >
            {summary.isPending ? (
              <Skeleton label="Loading impact" />
            ) : summary.isError ? (
              <ErrorState
                message="Impact unavailable"
                retry={() => void summary.refetch()}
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
                      <span>Distributed lots</span>
                    </div>
                  </div>
                  <div className="fg-impact-pill fg-impact-pill--saffron">
                    <span className="fg-impact-pill-icon" aria-hidden="true">
                      <Users size={18} />
                    </span>
                    <div>
                      <strong>{lots('RESERVED') ?? 0}</strong>
                      <span>Reserved lots</span>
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
          ) : donations.isError ? (
            <ErrorState
              message="Donations unavailable"
              retry={() => void donations.refetch()}
            />
          ) : recentRows.length ? (
            <>
              <div className="fg-donation-table-wrap">
                <table className="fg-donation-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Food Item</th>
                      <th scope="col">Quantity</th>
                      <th scope="col">Status</th>
                      <th scope="col">Posted On</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentRows.map((lot, index) => (
                      <tr key={lot.id}>
                        <td className="fg-table-index">{index + 1}</td>
                        <td>
                          <div className="fg-donation-item">
                            <DonationThumb
                              photoId={lot.photoId}
                              category={lot.category}
                              description={lot.description}
                            />
                            <div className="fg-donation-meta">
                              <strong>{lot.description}</strong>
                              <span>
                                <MapPin size={12} aria-hidden="true" />
                                {lotLocation(lot)}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="fg-table-qty">
                          {amount(lot.quantity, lot.unit)}
                        </td>
                        <td>
                          <span
                            className={`fg-status-pill ${statusClass(lot.status)}`}
                          >
                            <i aria-hidden="true" />
                            {label(lot.status)}
                          </span>
                        </td>
                        <td className="fg-table-date">{lotDate(lot)}<br /><ExpiryCountdown useBy={lot.useBy} /></td>
                        <td>
                          <Link
                            to={`/donor/donations/${lot.id}`}
                            className="fg-view-details-btn"
                          >
                            View Details
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="fg-donation-cards">
                {recentRows.map((lot) => (
                  <li key={lot.id} className="fg-donation-card">
                    <Link
                      to={`/donor/donations/${lot.id}`}
                      className="fg-donation-card-link"
                    >
                      <DonationThumb
                        photoId={lot.photoId}
                        category={lot.category}
                        description={lot.description}
                      />
                      <div className="fg-donation-card-body">
                        <div className="fg-donation-card-top">
                          <strong>{lot.description}</strong>
                          <span
                            className={`fg-status-pill ${statusClass(lot.status)}`}
                          >
                            <i aria-hidden="true" />
                            {label(lot.status)}
                          </span>
                        </div>
                        <span className="fg-donation-card-loc">
                          <MapPin size={12} aria-hidden="true" />
                          {lotLocation(lot)}
                        </span>
                        <div className="fg-donation-card-meta">
                          <span>{amount(lot.quantity, lot.unit)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lotDate(lot)} ? <ExpiryCountdown useBy={lot.useBy} /></span>
                        </div>
                      </div>
                      <ChevronRight
                        size={18}
                        className="fg-donation-card-arrow"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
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
          ) : allFood.isError ? (
            <ErrorState
              message="Food types unavailable"
              retry={() => void allFood.refetch()}
            />
          ) : (
            <div className="fg-category-grid">
              {categories.map((category) => (
                <div className="fg-category" key={category}>
                  <img
                    src={categoryFoodImage(category)}
                    alt=""
                    aria-hidden="true"
                    className="fg-category-photo"
                    loading="lazy"
                  />
                  <strong>{categoryTitle(category)}</strong>
                  <small>
                    {allFood.data.filter((row) => row.category === category).length}{' '}
                    lots
                  </small>
                </div>
              ))}
            </div>
          )}
        </DashboardPanel>
      </div>

      <div className="fg-donor-deliveries fg-dashboard-columns">
        <DashboardPanel title="Delivery tracking" to="/donor/deliveries">
          {deliveries.isPending ? (
            <Skeleton label="Loading deliveries" />
          ) : deliveries.isError ? (
            <ErrorState
              message="Deliveries unavailable"
              retry={() => void deliveries.refetch()}
            />
          ) : deliveryRows.length ? (
            <ul className="fg-record-list">
              {deliveryRows.slice(0, 4).map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>
                      {label(row.category)} · {amount(row.quantity, row.unit)}
                    </strong>
                    <small>
                      {label(row.status)} · Use by {localTime(row.useBy)} ? <ExpiryCountdown useBy={row.useBy} />
                    </small>
                  </div>
                  <Link to={`/donor/deliveries/${row.id}`}>Track</Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title="No active deliveries"
              description="Assigned deliveries will appear here."
            />
          )}
        </DashboardPanel>

        <DashboardPanel title="Donation totals by status and unit">
          {summary.isPending ? (
            <Skeleton label="Loading donation totals" />
          ) : summary.isError ? (
            <ErrorState
              message="Totals unavailable"
              retry={() => void summary.refetch()}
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
                    <small>{row.lots} lots</small>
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

