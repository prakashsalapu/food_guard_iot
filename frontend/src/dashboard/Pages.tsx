import { AdminUsers } from './AdminUsers';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Box,
  CircleAlert,
  Droplets,
  Gauge,
  HandHeart,
  Radio,
  Thermometer,
  Truck,
  Users,
  Wind,
} from 'lucide-react';
import { authApi } from '../auth/api';
import { roleNames } from '../auth/contracts';
import type { Role } from '../auth/contracts';
import {
  Badge,
  Card,
  ChartContainer,
  EmptyState,
  MetricCard,
  PageHeader,
  SensorCard,
} from '../components/ui/foundation';
import { itemPath, navigation } from './navigation';

const copy: Record<
  Role,
  { subtitle: string; metrics: [string, typeof Box][] }
> = {
  ADMIN: {
    subtitle: 'A clear view of your community operations.',
    metrics: [
      ['Participants', Users],
      ['Donations', HandHeart],
      ['Deliveries', Truck],
      ['Open alerts', CircleAlert],
    ],
  },
  DONOR: {
    subtitle: 'Your donations and their journey, in one place.',
    metrics: [
      ['Active donations', Box],
      ['Meals contributed', HandHeart],
      ['In delivery', Truck],
      ['Donation history', Activity],
    ],
  },
  ORPHANAGE: {
    subtitle: 'Coordinate food requests and incoming deliveries.',
    metrics: [
      ['Available nearby', Box],
      ['Food requests', HandHeart],
      ['Incoming deliveries', Truck],
      ['Received donations', Activity],
    ],
  },
  VOLUNTEER: {
    subtitle: 'Your delivery work and monitoring at a glance.',
    metrics: [
      ['Available tasks', Box],
      ['Active delivery', Truck],
      ['Assigned device', Radio],
      ['Risk alerts', CircleAlert],
    ],
  },
};
export function DashboardPage({ role }: { role: Role }) {
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
    enabled: role === 'VOLUNTEER',
  });
  return (
    <>
      <PageHeader
        eyebrow={`${roleNames[role]} workspace`}
        title={`${roleNames[role]} dashboard`}
        description={copy[role].subtitle}
      />
      <div className="fg-intro-band">
        <div>
          <span className="fg-kicker">YOUR WORKSPACE</span>
          <h2>Welcome to FoodGuard</h2>
          <p>
            Coordinate with your community and follow the work that matters.
          </p>
        </div>
        <span className="fg-intro-mark">
          <HandHeart size={30} />
        </span>
      </div>
      {role === 'VOLUNTEER' && (
        <Card className="fg-availability">
          <div>
            <h2>Volunteer availability</h2>
            <p>
              {profile.isPending
                ? 'Loading availability…'
                : profile.isError
                  ? 'Availability unavailable.'
                  : profile.data?.available
                    ? 'You are currently available.'
                    : 'You are currently unavailable.'}
            </p>
          </div>
          <Link
            className="fg-button fg-button--secondary"
            to="/account/profile/edit"
          >
            Update profile <ArrowRight size={16} />
          </Link>
        </Card>
      )}
      <div className="fg-section-heading">
        <div>
          <h2>Overview</h2>
          <p>Information will appear as services become available.</p>
        </div>
        <Badge>Services in development</Badge>
      </div>
      <div className="fg-metric-grid">
        {copy[role].metrics.map(([label, Icon]) => (
          <MetricCard
            key={label}
            label={label}
            icon={Icon}
            detail="Data unavailable"
          />
        ))}
      </div>
      {role === 'VOLUNTEER' ? (
        <>
          <div className="fg-section-heading">
            <div>
              <h2>Device monitoring</h2>
              <p>Readings require an assigned device and active delivery.</p>
            </div>
            <Link to={itemPath(role, 'monitoring')}>
              View monitoring <ArrowRight size={15} />
            </Link>
          </div>
          <div className="fg-sensor-grid">
            <SensorCard label="Temperature" icon={Thermometer} />
            <SensorCard label="Humidity" icon={Droplets} />
            <SensorCard label="BME688 gas resistance" icon={Wind} />
            <SensorCard label="MQ-2 sensor" icon={Gauge} />
          </div>
          <Card className="fg-alert-card">
            <CircleAlert size={19} />
            <div>
              <h2>Risk alerts</h2>
              <p>Alerts unavailable until monitoring is connected.</p>
            </div>
          </Card>
        </>
      ) : (
        <div className="fg-dashboard-columns">
          <ChartContainer
            title={
              role === 'ADMIN'
                ? 'Distribution analytics'
                : role === 'DONOR'
                  ? 'Donation activity'
                  : 'Incoming deliveries'
            }
            description="Activity will be shown here when available."
          />
          <Card>
            <div className="fg-card-heading">
              <div>
                <h2>
                  {role === 'ADMIN' ? 'System activity' : 'Recent activity'}
                </h2>
                <p>Updates for your workspace</p>
              </div>
              <Badge>Unavailable</Badge>
            </div>
            <EmptyState
              title="Activity unavailable"
              description="Updates will appear here when this service is available."
            />
          </Card>
        </div>
      )}
      <div className="fg-section-heading">
        <div>
          <h2>Explore your workspace</h2>
          <p>Go directly to a section.</p>
        </div>
      </div>
      <div className="fg-link-grid">
        {navigation[role].map(({ label, slug, icon: Icon, description }) => (
          <Link
            className="fg-section-link"
            key={slug}
            to={itemPath(role, slug)}
          >
            <span className="fg-section-icon">
              <Icon size={19} />
            </span>
            <span>
              <strong>{label}</strong>
              <small>{description}</small>
            </span>
            <ArrowRight size={17} />
          </Link>
        ))}
      </div>
    </>
  );
}
export function PlaceholderPage({ role }: { role: Role }) {
  const { section } = useParams();
  const selected = navigation[role].find((item) => item.slug === section);
  if (role === 'ADMIN' && section === 'users') return <AdminUsers />;
  if (!selected)
    return (
      <>
        <PageHeader
          title="Page not found"
          description="This section is not available."
        />
        <Link to={`/${role.toLowerCase()}/dashboard`}>Return to dashboard</Link>
      </>
    );
  return (
    <>
      <PageHeader
        eyebrow={`${roleNames[role]} workspace`}
        title={selected.label}
        description={selected.description}
      />
      <Card>
        <div className="fg-card-heading">
          <div>
            <h2>{selected.label}</h2>
            <p>This section is being prepared.</p>
          </div>
          <Badge>Unavailable</Badge>
        </div>
        <EmptyState
          icon={selected.icon}
          title={`${selected.label} is not available yet`}
          description="This service has not been implemented. No live information is shown."
        />
      </Card>
      {role === 'VOLUNTEER' && section === 'monitoring' && (
        <div className="fg-sensor-grid">
          <SensorCard label="Temperature" icon={Thermometer} />
          <SensorCard label="Humidity" icon={Droplets} />
          <SensorCard label="BME688 gas resistance" icon={Wind} />
          <SensorCard label="MQ-2 sensor" icon={Gauge} />
        </div>
      )}
    </>
  );
}
