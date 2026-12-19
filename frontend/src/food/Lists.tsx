import { deliveryApi, keys as deliveryKeys } from '../volunteer/api';
import { StatusBadge } from '../components/ui/StatusBadge';
import { FoodCard } from './FoodDisplay';
import { InlineSelect } from './DonationForm';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/foundation';
import { authApi } from '../auth/api';
import {
  selectableCategories,
  foodApi,
  foodKeys,
  label,
  statuses,
  type Filters,
  type Food,
} from './api';
import { FoodMap } from './Map';
import { NearbyDiscovery } from './NearbyDiscovery';
import { Failure, More, usePages } from './shared';

export type Workspace = 'donor' | 'orphanage';
export function LotCard({ lot, role, donorName }: { lot: Food; role: Workspace; donorName?: string }) {
  const { search } = useLocation();
  return <FoodCard food={lot} href={'/' + role + '/donations/' + lot.id}>{donorName && <span>Donor: {donorName}</span>}<Link className="fg-button fg-button--primary" state={{ listSearch: search }} to={'/' + role + '/donations/' + lot.id}>View details</Link></FoodCard>;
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
        distances of the listed donations. Pickup addresses appear after allocation.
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
export function LotList(props: { role: Workspace; history?: boolean }) {
  return props.role === 'orphanage' ? <NearbyDiscovery LotCard={LotCard} /> : <ExistingLotList {...props} />;
}

function ExistingLotList({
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
  const [categoryDraft, setCategoryDraft] = useState(() => params.get('category') ?? '');
  const [unitDraft, setUnitDraft] = useState(() => params.get('unit') ?? '');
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
            ? 'Eligible food donations, nearest first.'
            : history
              ? 'Open a donation to review its recorded changes and outcome.'
              : 'Manage your published food donations.'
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
          <div><input type="hidden" name="category" value={categoryDraft} /><InlineSelect required={false} label="Category" value={categoryDraft} options={[{ value: '', label: 'All categories' }, ...selectableCategories.map(value => ({ value, label: label(value) }))]} onChange={value => { setCategoryDraft(value); if (!nearby) { const next = new URLSearchParams(params); if (value) next.set('category', value); else next.delete('category'); setParams(next); } }} /></div>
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
              <div><input type="hidden" name="unit" value={unitDraft} /><InlineSelect required={false} label="Unit" value={unitDraft} options={[{ value: '', label: 'All units' }, { value: 'SERVING', label: 'Servings' }, { value: 'KG', label: 'Kilograms' }]} onChange={setUnitDraft} /></div>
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
            <fieldset className="food-status-filters" aria-label="Donation status"><legend>Status</legend><input type="hidden" name="status" value={filters.status ?? ''} />{['', ...statuses].map(value => <button type="button" key={value} aria-pressed={(filters.status ?? '') === value} onClick={() => { const next = new URLSearchParams(params); if (value) next.set('status', value); else next.delete('status'); setParams(next); }}>{value ? label(value) : 'All statuses'}</button>)}</fieldset>
          )}
          {nearby && <Button>Apply filters</Button>}
          <Button
            variant="secondary"
            type="button"
            onClick={(e) => {
              e.currentTarget.form?.reset();
              setParams({});
              setCategoryDraft(''); setUnitDraft('');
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
        {nearby ? 'Search loaded donations' : 'Search donations'}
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
                  : 'Published donations matching your filters appear here.'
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
function RequestFoodCard({ deliveryId, href, children }: { deliveryId: string; href: string; children: React.ReactNode }) {
  const query = useQuery({ queryKey: deliveryKeys.detail(deliveryId), queryFn: () => deliveryApi.detail(deliveryId), refetchInterval: 15000 });
  if (query.isPending) return <Skeleton label="Loading allocated food" />;
  if (query.isError) return <Failure error={query.error} retry={query.refetch} />;
  return <FoodCard food={query.data} href={href}>{children}</FoodCard>;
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
              ? 'Accepted donations recorded as distributed.'
              : mode === 'allocated'
                ? 'Your active food reservations.'
                : 'The first eligible food request reserves the entire donation automatically.'
          }
        />
      )}
      {(mode === 'requests' || mode === 'history') && (
        role === 'orphanage' && !lot ? (
          <Card>
            <InlineSelect required={false} label="Request status" value={status} options={[{ value: '', label: 'All requests' }, { value: 'ACCEPTED', label: 'Accepted' }, { value: 'CANCELLED', label: 'Cancelled' }]} onChange={setStatus} />
          </Card>
        ) : (
          <div className="delivery-tabs food-status-filters" role="group" aria-label="Request status">{[['', 'All requests'], ['ACCEPTED', 'Accepted'], ['CANCELLED', 'Cancelled']].map(([value, text]) => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{text}</button>)}</div>
        )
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
                <RequestFoodCard key={r.id} deliveryId={r.deliveryId} href={'/' + role + '/requests/' + r.id}>
                  <div className="food-request-meta"><span>Request <StatusBadge status={r.status} /></span><time dateTime={r.createdAt}>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(r.createdAt))}</time></div>
                  <Link className="fg-button fg-button--primary" to={'/' + role + '/requests/' + r.id}>View request</Link>
                  <Link className="fg-button fg-button--secondary" to={'/' + role + '/deliveries/' + r.deliveryId}>View delivery</Link>
                </RequestFoodCard>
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
