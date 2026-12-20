import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '../auth/contracts';
import { roleNames } from '../auth/contracts';
import { useQuery } from '@tanstack/react-query';
import { authApi } from '../auth/api';
import { usableData } from '../lib/query-client';
import { Card, Skeleton } from '../components/ui/foundation';
import { roleBannerImages } from './assets/roleBannerImages';

const copy: Record<Role, string> = {
  DONOR: 'Thank you for turning surplus food into meaningful community support.',
  VOLUNTEER: 'Deliver food, spread kindness, and make a difference in your community.',
  ORPHANAGE: 'Your food donations, requests and incoming deliveries at a glance.',
  ADMIN: 'Monitor platform operations and coordinate responsible food distribution.',
};

export function WelcomeBanner({
  role,
  action,
}: {
  role: Role;
  action?: { label: string; to: string };
}) {
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
  });
  const hero = roleBannerImages[role];
  const profileData = usableData(profile);
  const name = profileData?.displayName;
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (role === 'ADMIN') {
    return <section className="fg-welcome fg-welcome--admin fg-welcome--food">
      <div className="fg-welcome-copy"><span className="fg-kicker">{roleNames[role]} workspace</span>
        <h1 className="fg-welcome-heading"><span className="fg-welcome-greeting">{greeting}{name && ','}</span><span className="fg-welcome-name">{name}!</span></h1>
        <p>{copy[role]}</p>{profile.isError && <small>{profileData ? 'Profile refresh failed.' : 'Profile name unavailable.'} <button type="button" onClick={() => void profile.refetch()}>Retry</button></small>}
        {action && <Link className="fg-button fg-button--primary" to={action.to}>{action.label}<ArrowRight size={16} /></Link>}
      </div>
      <div className="fg-welcome-food-gallery"><img className="fg-welcome-role-image" src={hero.src} alt={hero.alt} width={1024} height={466} fetchPriority="high" /></div>
    </section>;
  }

  if (role === 'DONOR' || role === 'VOLUNTEER' || role === 'ORPHANAGE') {
    return (
      <section className={`fg-welcome fg-welcome--${role.toLowerCase()} fg-welcome--food`}>
        <svg
          className="fg-welcome-skyline"
          viewBox="0 0 360 120"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M40 120V82L54 64L68 82V120M95 120V68L112 42L129 68V120M152 120V46L172 16L192 46V120M218 120V74L234 52L250 74V120"
            fill="#e9cf9c"
            opacity="0.32"
          />
        </svg>
        <div className="fg-welcome-copy">
          <span className="fg-kicker">{roleNames[role]} workspace</span>
          <h1 className="fg-welcome-heading">
          <span className="fg-welcome-greeting">{role === 'DONOR' || role === 'VOLUNTEER' ? greeting : 'Welcome'}{name && ','}</span>
          <span className="fg-welcome-name">{name}!</span>
        </h1>
          <p>{copy[role]}</p>
          {profile.isError && <small>{profileData ? 'Profile refresh failed.' : 'Profile name unavailable.'} <button type="button" onClick={() => void profile.refetch()}>Retry</button></small>}
          {action && (
            <Link className="fg-button fg-button--primary" to={action.to}>
              {action.label}
              <ArrowRight size={16} />
            </Link>
          )}
        </div>
        <div className="fg-welcome-food-gallery">
          <img className="fg-welcome-role-image" src={hero.src} alt={hero.alt} width={1024} height={466} loading="eager" fetchPriority="high" />
        </div>
      </section>
    );
  }

  return null;
}

export function StatCard({
  to,
  label,
  value,
  icon: Icon,
  tone = 'green',
  detail,
  accentImage,
  loading,
  error,
}: {
  to?: string;
  label: string;
  value?: string | number;
  icon: LucideIcon;
  tone?: 'green' | 'orange' | 'lime' | 'rose';
  detail?: string;
  accentImage?: string;
  loading?: boolean;
  error?: boolean;
}) {
  const content = (
    <Card className={`fg-stat fg-stat--${tone}`}>
      <div className="fg-stat-main">
        <span className="fg-stat-icon">
          <Icon size={20} aria-hidden="true" />
        </span>
        <div className="fg-stat-body">
          <span className="fg-stat-value">
            {loading ? (
              <Skeleton label={`Loading ${label}`} />
            ) : error ? (
              'Unavailable'
            ) : (
              (value ?? '—')
            )}
          </span>
          <span className="fg-stat-label">{label}</span>
          {detail && <small>{detail}</small>}
        </div>
      </div>
      {accentImage && (
        <img
          src={accentImage}
          alt=""
          aria-hidden="true"
          className="fg-stat-thumb"
          loading="lazy"
        />
      )}
    </Card>
  );
  return to ? <Link className="fg-stat-link" to={to}>{content}</Link> : content;
}

export function DashboardPanel({
  title,
  subtitle,
  icon: Icon,
  badge,
  children,
  to,
  linkLabel,
  className,
}: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  badge?: string;
  children: ReactNode;
  to?: string;
  linkLabel?: string;
  className?: string;
}) {
  return (
    <Card className={`fg-panel ${className ?? ''}`}>
      <div className="fg-panel-head">
        <div className="fg-panel-title-wrap">
          {Icon && (
            <span className="fg-panel-icon" aria-hidden="true">
              <Icon size={18} />
            </span>
          )}
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="fg-panel-sub">{subtitle}</p>}
          </div>
        </div>
        <div className="fg-panel-head-right">
          {badge && <span className="fg-badge">{badge}</span>}
          {to && (
            <Link to={to}>
              {linkLabel || 'View all'} <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </div>
      {children}
    </Card>
  );
}
