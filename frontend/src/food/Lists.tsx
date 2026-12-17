import { ExpiryCountdown } from './ExpiryCountdown';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, MapPin } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { authApi } from '../auth/api';
import {
  amount,
  selectableCategories,
  foodApi,
  foodKeys,
  label,
  localTime,
  statuses,
  type Filters,
  type Food,
} from './api';
import { FoodMap } from './Map';
import { Failure, More, PrivatePhoto, usePages } from './shared';

export type Workspace = 'donor' | 'orphanage';
const cardDate = (value: string) => {
  const date = new Date(value);
  return `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(date)}, ${new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date)}`;
};
export function LotCard({
  lot,
  role,
  donorName,
}: {
  lot: Food;
  role: Workspace;
  donorName?: string;
}) {
  const { search } = useLocation();
  return (
    <Card className="food-lot food-donation-card">
      <div className="food-donation-photo">
        {lot.photoId ? (
          <PrivatePhoto id={lot.photoId} />
        ) : (
          <span>No photo provided</span>
        )}
        <span
          className={`food-photo-status food-status--${lot.status.toLowerCase()}`}
        >
          <Badge>{label(lot.status)}</Badge>
        </span>
      </div>
      <h2>
        <Link
          state={{ listSearch: search }}
          to={'/' + role + '/donations/' + lot.id}
        >
          {lot.description}
        </Link>
      </h2>
      <div className="food-tags">
        <Badge>{label(lot.category)}</Badge>
        {lot.foodTags.map((tag) => <Badge key={tag}>{tag}</Badge>)}
        {lot.status === 'AVAILABLE' &&
          Date.parse(lot.useBy) > Date.now() &&
          Date.parse(lot.useBy) - Date.now() <= 7200000 && (
            <span className="food-urgent">Expiring soon</span>
          )}
      </div>
      <dl className="food-facts">
        <dt>Quantity</dt>
        <dd>{amount(lot.quantity, lot.unit)}</dd>
        {role === 'donor' && lot.pickupAddress ? (
          <>
            <dt>Pickup</dt>
            <dd className="food-card-location">{lot.pickupAddress}</dd>
          </>
        ) : lot.distanceM !== undefined ? (
          <>
            <dt>Distance</dt>
            <dd>
              <MapPin size={15} /> About {lot.distanceM} m away
            </dd>
          </>
        ) : null}
        <dt>Use by</dt>
        <dd>
          <time dateTime={lot.useBy}>{cardDate(lot.useBy)}</time>
          <ExpiryCountdown useBy={lot.useBy} compact />
        </dd>
        <dt>Allergens</dt>
        <dd>{lot.allergens.join(', ') || 'UNKNOWN'}</dd>
        {role !== 'donor' && donorName && (
          <>
            <dt>Donor</dt>
            <dd>{donorName}</dd>
          </>
        )}
      </dl>
      {lot.createdAt && (
        <time className="food-card-timestamp" dateTime={lot.createdAt}>
          {cardDate(lot.createdAt)}
        </time>
      )}
      <Link
        className="food-card-action"
        state={{ listSearch: search }}
        to={'/' + role + '/donations/' + lot.id}
      >
        View details <ArrowUpRight size={15} />
      </Link>
    </Card>
  );
}
function DiscoveryMap({ radius, lots }: { radius?: string; lots: Food[] }) {
  const org = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
  });
  if (org.isError) return <Failure error={org.error} retry={org.refetch} />;
  return (
    <Card>
      <h2>Search area</h2>
      <p>
        Centred on your registered service point. Rings show the approximate
        distances of the listed lots. Pickup addresses appear after allocation.
      </p>
      {org.data ? (
        <FoodMap
          point={org.data.servicePoint}
          distances={lots.flatMap((l) =>
            l.distanceM === undefined ? [] : [l.distanceM],
          )}
          radius={radius ? Number(radius) : undefined}
        />
      ) : (
        <Skeleton />
      )}
    </Card>
  );
}
const quantityInput = '[0-9]{1,9}(\\.[0-9]{1,3})?';
export function LotList({
  role,
  history = false,
}: {
  role: Workspace;
  history?: boolean;
}) {
  const nearby = role === 'orphanage';
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
    enabled: nearby,
  });
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const filters: Filters = {};
  if (!nearby && search.trim()) filters.search = search.trim();
  const allowed = nearby
    ? ([
        'category',
        'unit',
        'radiusM',
        'minQuantity',
        'maxQuantity',
        'useByAfter',
      ] as const)
    : (['status', 'category'] as const);
  for (const key of allowed) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  const q = usePages(foodKeys.list(role, filters), (cursor) =>
    foodApi.list(filters, cursor),
  );
  const [validation, setValidation] = useState('');
  const rows =
    q.data?.pages?.flatMap((page) =>
      Array.isArray(page?.data) ? page.data : [],
    ) ?? [];
  const visible = nearby ? rows.filter((lot) =>
    [lot.description, label(lot.category), ...(lot.foodTags ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  ) : rows;
  const title = nearby
    ? 'Available nearby food'
    : history
      ? 'Donation history'
      : 'My donations';
  return (
    <>
      <PageHeader
        eyebrow={nearby ? 'Orphanage workspace' : 'Donor workspace'}
        title={title}
        description={
          nearby
            ? 'Eligible full lots, nearest first.'
            : history
              ? 'Open a donation to review its recorded changes and outcome.'
              : 'Manage your published food lots.'
        }
      />
      {nearby &&
        profile.data &&
        !profile.data.capacities.some(
          (c) => Number(c.maximum) > Number(c.reserved),
        ) && (
          <Card>
            <p>
              Set receiving capacity to discover food and receive nearby
              donation notifications.
            </p>
            <Link to="/account/profile/edit">Set receiving capacity</Link>
          </Card>
        )}
      {!nearby && (
        <Link
          className="fg-button fg-button--primary"
          to="/donor/create-donation"
        >
          Create donation
        </Link>
      )}
      <Card>
        <form
          className="food-filters"
          key={params.toString()}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const next = new URLSearchParams();
            for (const key of allowed) {
              const value = String(data.get(key) ?? '').trim();
              if (value)
                next.set(
                  key,
                  key === 'useByAfter' ? new Date(value).toISOString() : value,
                );
            }
            const min = next.get('minQuantity'),
              max = next.get('maxQuantity');
            if (
              (min && +min <= 0) ||
              (max && +max <= 0) ||
              (min && max && +min > +max)
            ) {
              setValidation(
                'Use positive quantities with a maximum at least as large as the minimum.',
              );
              return;
            }
            setValidation('');
            setParams(next);
          }}
        >
          <label>
            Category
            <select name="category" defaultValue={filters.category} onChange={nearby ? undefined : (e) => { const next = new URLSearchParams(params); e.target.value ? next.set('category', e.target.value) : next.delete('category'); setParams(next); }}>
              <option value="">All categories</option>
              {selectableCategories.map((c) => (
                <option key={c} value={c}>
                  {label(c)}
                </option>
              ))}
            </select>
          </label>
          {nearby ? (
            <>
              <label>
                Search radius (metres)
                <input
                  type="number"
                  step="any"
                  min=".01"
                  name="radiusM"
                  placeholder="Service default"
                  defaultValue={filters.radiusM}
                />
              </label>
              <label>
                Unit
                <select name="unit" defaultValue={filters.unit}>
                  <option value="">All units</option>
                  <option value="SERVING">Servings</option>
                  <option value="KG">Kilograms</option>
                </select>
              </label>
              <label>
                Minimum quantity
                <input
                  name="minQuantity"
                  inputMode="decimal"
                  pattern={quantityInput}
                  defaultValue={filters.minQuantity}
                />
              </label>
              <label>
                Maximum quantity
                <input
                  name="maxQuantity"
                  inputMode="decimal"
                  pattern={quantityInput}
                  defaultValue={filters.maxQuantity}
                />
              </label>
              <label>
                Use-by after
                <input
                  type="datetime-local"
                  name="useByAfter"
                  defaultValue={
                    filters.useByAfter &&
                    Number.isFinite(Date.parse(filters.useByAfter))
                      ? new Date(
                          Date.parse(filters.useByAfter) -
                            new Date(filters.useByAfter).getTimezoneOffset() *
                              60000,
                        )
                          .toISOString()
                          .slice(0, 16)
                      : ''
                  }
                />
              </label>
            </>
          ) : (
            <label>
              Status
              <select name="status" defaultValue={filters.status} onChange={(e) => { const next = new URLSearchParams(params); e.target.value ? next.set('status', e.target.value) : next.delete('status'); setParams(next); }}>
                <option value="">All statuses</option>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {nearby && <Button>Apply filters</Button>}
          <Button
            variant="secondary"
            type="button"
            onClick={(e) => {
              e.currentTarget.form?.reset();
              setParams({});
              setSearch('');
              setValidation('');
            }}
          >
            Clear filters
          </Button>
        </form>
        {validation && <p role="alert">{validation}</p>}
      </Card>
      <label className="food-search">
        {nearby ? 'Search loaded lots' : 'Search donations'}
        <input
          type="search"
          placeholder="Description, category or tag"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {nearby && <DiscoveryMap radius={filters.radiusM} lots={visible} />}
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Skeleton label="Loading donations" />
      ) : (
        <>
          {visible.length ? (
            <div className="food-grid">
              {visible.map((lot) => (
                <LotCard key={lot.id} lot={lot} role={role} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No matching donations"
              description={
                nearby
                  ? 'Check your filters, registered location and available capacity.'
                  : 'Published lots matching your filters appear here.'
              }
            />
          )}
          <More
            more={q.hasNextPage}
            busy={q.isFetchingNextPage}
            next={q.fetchNextPage}
          />
        </>
      )}
    </>
  );
}
export function Requests({
  role,
  mode = 'requests',
  lot,
}: {
  role: Workspace;
  mode?: 'requests' | 'allocated' | 'received' | 'history';
  lot?: string;
}) {
  const [status, setStatus] = useState('');
  const filters: Filters =
    mode === 'allocated'
      ? { allocated: 'true' }
      : mode === 'received'
        ? { status: 'ACCEPTED' }
        : status
          ? { status }
          : {};
  const q = usePages(foodKeys.requests(role, filters, lot), (cursor) =>
    foodApi.requests(filters, cursor, lot),
  );
  const rows =
    q.data?.pages
      .flatMap((p) => p.data)
      .filter(
        (r) => mode !== 'received' || r.donationStatus === 'DISTRIBUTED',
      ) ?? [];
  const title =
    mode === 'allocated'
      ? 'Allocated donations'
      : mode === 'received'
        ? 'Received donations'
        : mode === 'history'
          ? 'Donation history'
          : role === 'donor'
            ? 'Incoming food requests'
            : 'My requests';
  return (
    <>
      {lot ? (
        <h2>{title}</h2>
      ) : (
        <PageHeader
          title={title}
          eyebrow={label(role) + ' workspace'}
          description={
            mode === 'received'
              ? 'Accepted lots recorded as distributed.'
              : mode === 'allocated'
                ? 'Your active full-lot allocations.'
                : 'The first eligible request reserves the entire lot automatically.'
          }
        />
      )}
      {(mode === 'requests' || mode === 'history') && (
        <label className="food-search">
          Request status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All requests</option>
            <option value="ACCEPTED">Accepted</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </label>
      )}
      {q.isError ? (
        <Failure error={q.error} retry={q.refetch} />
      ) : q.isPending ? (
        <Skeleton />
      ) : (
        <>
          {rows.length ? (
            <div className="food-grid">
              {rows.map((r) => (
                <Card key={r.id} className="food-lot">
                  <div className="food-row">
                    <span className="fg-kicker">Full lot</span>
                    <Badge>{label(r.status)}</Badge>
                  </div>
                  <h2>{amount(r.quantity, r.unit)}</h2>
                  <p>
                    {label(r.donationStatus)} · {localTime(r.createdAt)}
                  </p>
                  <Link to={'/' + role + '/requests/' + r.id}>
                    View request <ArrowUpRight size={15} />
                  </Link>
                  <Link to={'/' + role + '/deliveries/' + r.deliveryId}>
                    View delivery
                  </Link>
                </Card>
              ))}
            </div>
          ) : (
            <EmptyState
              title={
                mode === 'received'
                  ? 'No received donations in these results'
                  : 'No matching requests'
              }
              description={
                q.hasNextPage
                  ? 'Load more to review older requests.'
                  : 'Requests matching this view will appear here.'
              }
            />
          )}
          <More
            more={q.hasNextPage}
            busy={q.isFetchingNextPage}
            next={q.fetchNextPage}
          />
        </>
      )}
    </>
  );
}
