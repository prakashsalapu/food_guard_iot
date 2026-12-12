import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, HandHeart, MapPin } from 'lucide-react';
import {
  Card,
  PageHeader,
  Skeleton,
  EmptyState,
  DataTable,
} from '../components/ui/foundation';
import { foodApi, foodKeys, label, amount } from './api';
import { authApi } from '../auth/api';
import { Failure } from './shared';
import type { Workspace } from './Lists';
import { navigation, itemPath } from '../dashboard/navigation';

function DonorOverview() {
  const q = useQuery({
    queryKey: foodKeys.summary,
    queryFn: foodApi.summary,
    refetchOnWindowFocus: true,
  });
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <Skeleton label="Loading donation totals" />;
  return (
    <Card>
      <h2>Donation totals</h2>
      {q.data.length ? (
        <DataTable headers={['Status', 'Lots', 'Posted quantity']}>
          {q.data.map((r) => (
            <tr key={r.status + r.unit}>
              <td>{label(r.status)}</td>
              <td>{r.lots}</td>
              <td>{amount(r.quantity, r.unit)}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <EmptyState
          title="No donations posted"
          description="Publish your first lot to see its quantity and status here."
        />
      )}
    </Card>
  );
}
function OrphanageOverview() {
  const q = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
    refetchOnWindowFocus: true,
  });
  if (q.isError) return <Failure error={q.error} retry={q.refetch} />;
  if (!q.data) return <Skeleton label="Loading capacity" />;
  return (
    <Card>
      <div className="food-row">
        <h2>Receiving capacity</h2>
        <Link to="/account/profile/edit">Edit capacity</Link>
      </div>
      {q.data.capacities.length ? (
        <DataTable headers={['Unit', 'Reserved', 'Maximum']}>
          {q.data.capacities.map((c) => (
            <tr key={c.unit}>
              <td>{c.unit === 'KG' ? 'Kilograms' : 'Servings'}</td>
              <td>{amount(c.reserved, c.unit)}</td>
              <td>{amount(c.maximum, c.unit)}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <EmptyState
          title="Set your receiving capacity"
          description="Add capacity in your profile to discover eligible lots."
        />
      )}
    </Card>
  );
}
export function FoodDashboard({ role }: { role: Workspace }) {
  const donor = role === 'donor';
  const Icon = donor ? HandHeart : MapPin;
  const backendRole = donor ? 'DONOR' : 'ORPHANAGE';
  return (
    <>
      <PageHeader
        eyebrow={label(role) + ' workspace'}
        title={label(role) + ' dashboard'}
      />
      <div className="fg-intro-band">
        <div>
          <h2>
            {donor
              ? 'Share a food donation'
              : 'Find food for your organization'}
          </h2>
          <p>
            {donor
              ? 'Publish a lot with its quantity, declared use-by and pickup details.'
              : 'Discover nearby lots that fit your remaining capacity.'}
          </p>
          <Link
            className="fg-button fg-button--secondary"
            to={donor ? '/donor/create-donation' : '/orphanage/nearby'}
          >
            {donor ? 'Create donation' : 'Discover nearby food'}{' '}
            <ArrowRight size={16} />
          </Link>
        </div>
        <span className="fg-intro-mark">
          <Icon size={30} />
        </span>
      </div>
      {donor ? <DonorOverview /> : <OrphanageOverview />}
      <h2>Your workspace</h2>
      <div className="fg-link-grid">
        {navigation[backendRole].map(
          ({ label: name, slug, description, icon: Item }) => (
            <Link
              className="fg-section-link"
              to={itemPath(backendRole, slug)}
              key={slug}
            >
              <span className="fg-section-icon">
                <Item size={18} />
              </span>
              <span>
                <strong>{name}</strong>
                <small>
                  {['deliveries', 'notifications'].includes(slug)
                    ? 'Service unavailable'
                    : description}
                </small>
              </span>
              <ArrowRight size={16} />
            </Link>
          ),
        )}
      </div>
    </>
  );
}
