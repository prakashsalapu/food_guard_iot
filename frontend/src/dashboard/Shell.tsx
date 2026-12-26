import { Suspense, useEffect, useRef, useState } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronsLeft,
  ClipboardList,
  HeartHandshake,
  Home,
  Menu,
  PlusCircle,
  Box,
  Radio,
  Search,
  Settings,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { authApi } from '../auth/api';
import { usableData } from '../lib/query-client';
import { ProfileAvatar } from '../auth/ProfileAvatar';
import { homePath, isOperational, roleNames } from '../auth/contracts';
import type { User } from '../auth/contracts';
import { foodAssets } from './assets/foodAssets';
import { Notifications } from './Notifications';
import {
  itemPath,
  navigation,
  overviewIcon as OverviewIcon,
} from './navigation';

export function DashboardShell({ user, recovery }: { user: User; recovery?: { message: string; loading: boolean; retry: () => void } }) {
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [searchError, setSearchError] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchIndex, setSearchIndex] = useState(-1);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const operational = isOperational(user);
  const isDonor = user.role === 'DONOR';
  const isRoleDashboard = operational;
  const items = operational ? navigation[user.role] : [];
  const searchOptions = [...items.map(item => ({ label: item.label, to: itemPath(user.role, item.slug) })), { label: 'Profile', to: '/account/profile' }]
    .filter(option => option.label.toLowerCase().includes(search.trim().toLowerCase()));
  const chooseSearchOption = (to: string) => {
    navigate(to);
    setSearch('');
    setSearchError('');
    setSearchOpen(false);
    setSearchIndex(-1);
  };
  const roleBottomLinks = user.role === 'VOLUNTEER'
    ? [{ to: '/volunteer/tasks', label: 'Tasks', icon: ClipboardList }, { to: '/volunteer/delivery', label: 'Delivery', icon: Truck }, { to: '/volunteer/monitoring', label: 'Devices', icon: Radio }]
    : [{ to: '/orphanage/requests', label: 'Request food', icon: ClipboardList }, { to: '/orphanage/nearby', label: 'Discover Food', icon: Search }, { to: '/orphanage/deliveries', label: 'Deliveries', icon: Truck }];
  const profile = useQuery({
    queryKey: ['private', 'profile'],
    queryFn: authApi.profile,
  });

  const profileData = usableData(profile);
  const displayName = profileData?.displayName ?? 'Account';

  const firstName = profileData?.displayName.trim().split(/\s+/)[0] || 'Account';

  const active = items.find(
    (item) => location.pathname.split('/')[2] === item.slug,
  );
  const onSettingsRoute =
    location.pathname.startsWith('/account/profile') ||
    location.pathname === '/account/password' ||
    location.pathname === '/admin/settings' ||
    location.pathname === '/donor/settings';

  const title =
    active?.label ??
    (location.pathname.startsWith('/orphanage/donations/') ||
    location.pathname.startsWith('/donor/donations/')
      ? 'Donation details'
      : location.pathname.startsWith('/donor/requests/')
        ? 'Request details'
        : location.pathname.startsWith('/donor/deliveries/')
          ? 'Delivery tracking'
          : location.pathname.startsWith('/account/profile/edit')
            ? 'Edit profile'
            : location.pathname === '/account/password'
              ? 'Change password'
              : onSettingsRoute
                ? 'Profile'
                : location.pathname === '/account/status'
                  ? 'Account status'
                  : isRoleDashboard ? 'Dashboard' : 'Overview');

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else if (dialog.current?.open) dialog.current.close();
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  const nav = (
    <>
      <div className="fg-nav-label">WORKSPACE</div>
      <NavLink
        to={homePath(user)}
        aria-label={operational ? (isRoleDashboard ? 'Dashboard' : 'Overview') : 'Account status'}
        title={operational ? (isRoleDashboard ? 'Dashboard' : 'Overview') : 'Account status'}
        end
        className={({ isActive }) =>
          `fg-nav-item ${isActive ? 'is-active' : ''}`
        }
      >
        <OverviewIcon size={18} />
        <span>{operational ? (isRoleDashboard ? 'Dashboard' : 'Overview') : 'Account status'}</span>
      </NavLink>
      {items.map(({ label, slug, icon: Icon }) => (
        <NavLink
          key={slug}
          aria-label={label}
          title={label}
          to={itemPath(user.role, slug)}
          className={({ isActive }) =>
            `fg-nav-item ${isActive ? 'is-active' : ''}`
          }
        >
          <Icon size={18} />
          <span>{label}</span>
        </NavLink>
      ))}
      <div className="fg-nav-label fg-account-label">ACCOUNT</div>
      <NavLink
        to="/account/profile"
        aria-label="Settings"
        title="Settings"
        className={`fg-nav-item ${onSettingsRoute ? 'is-active' : ''}`}
      >
        <Settings size={18} />
        <span>Settings</span>
      </NavLink>
    </>
  );

  return (
    <div
      className={`fg-shell ${collapsed ? 'is-collapsed' : ''} ${isDonor ? 'fg-shell--donor' : operational && user.role !== 'ADMIN' ? 'fg-shell--role' : user.role === 'ADMIN' ? 'fg-shell--admin' : ''}`}
      key={user.id}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="fg-sidebar">
        <div className="fg-sidebar-mandala" aria-hidden="true">
          <svg viewBox="0 0 120 120" fill="none">
            <circle cx="0" cy="0" r="88" stroke="currentColor" strokeWidth="1" />
            <circle
              cx="0"
              cy="0"
              r="68"
              stroke="currentColor"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <circle cx="0" cy="0" r="46" stroke="currentColor" strokeWidth="1" />
          </svg>
        </div>
        <Link to={homePath(user)} className="fg-logo">
          <span className="fg-logo-mark">
            <HeartHandshake size={21} />
          </span>
          <span className="fg-logo-copy">
            <strong>FoodGuard</strong>
            <small>Food for a Better Tomorrow</small>
          </span>
        </Link>
        <nav aria-label="Workspace navigation">{nav}</nav>
        <div className="fg-sidebar-art" aria-hidden="true">
          <svg
            className="fg-sidebar-skyline"
            viewBox="0 0 244 74"
            fill="none"
            preserveAspectRatio="none"
          >
            <path
              d="M0 64 Q40 48 82 58 T165 54 T244 62 V74 H0 Z"
              fill="#195c34"
              opacity="0.55"
            />
            <path
              d="M42 54 V40 L48 31 L54 40 V54 M70 55 V34 L76 22 L82 34 V55 M108 54 V24 L117 10 L126 24 V54 M144 55 V32 L152 20 L160 32 V55 M178 56 V39 L185 28 L192 39 V56"
              stroke="#d4b34e"
              strokeWidth="1.2"
              opacity="0.55"
            />
          </svg>
          <img
            src={foodAssets.sidebarThali}
            alt=""
            className="fg-sidebar-thali"
            loading="lazy"
          />
        </div>
      </aside>
      <dialog
        ref={dialog}
        className="fg-drawer"
        onCancel={() => setOpen(false)}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div className="fg-drawer-head">
          <span className="fg-drawer-brand">
            <span className="fg-logo-mark">
              <HeartHandshake size={19} />
            </span>
            <span className="fg-logo-copy">
              <strong>FoodGuard</strong>
              <small>Food for a Better Tomorrow</small>
            </span>
          </span>
          <button
            className="fg-icon-button"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <nav aria-label="Mobile workspace navigation">{nav}</nav>
      </dialog>
      <div className="fg-workspace">
        <header className="fg-topbar">
          <div className="fg-top-left">
            <button
              ref={trigger}
              className="fg-icon-button fg-mobile-menu"
              aria-label="Open navigation"
              onClick={() => setOpen(true)}
            >
              <Menu size={20} />
            </button>
            <button
              className="fg-icon-button fg-collapse"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-pressed={collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              <ChevronsLeft size={19} />
            </button>
            <nav aria-label="Breadcrumb" className="fg-breadcrumb">
              {isRoleDashboard && operational ? <Link to={homePath(user)}>{roleNames[user.role]}</Link> : <span>{roleNames[user.role]}</span>}
              <span aria-hidden="true">/</span>
              {user.role === 'ADMIN' && active ? <Link to={itemPath(user.role, active.slug)}><strong>{title}</strong></Link> : <strong>{title}</strong>}
            </nav>
            <Link to={homePath(user)} className="fg-mobile-brand">
              <span className="fg-logo-mark">
                <HeartHandshake size={18} />
              </span>
              <span className="fg-logo-copy">
                <strong>FoodGuard</strong>
                <small>Food for a Better Tomorrow</small>
              </span>
            </Link>
          </div>
          <div className="fg-top-actions">
            {operational && <Notifications />}
            {operational && (
              <form
                className="fg-page-search"
                role="search"
                onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setSearchOpen(false); setSearchIndex(-1); } }}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (searchOpen && searchIndex >= 0 && searchOptions[searchIndex]) {
                    chooseSearchOption(searchOptions[searchIndex].to);
                    return;
                  }
                  const term = search.trim().toLowerCase();
                  if (!term) {
                    setSearchError('No matching workspace page.');
                    return;
                  }
                  if ('settings'.includes(term) || 'profile'.includes(term)) {
                    chooseSearchOption('/account/profile');
                    return;
                  }
                  const match = items.find((item) =>
                    item.label.toLowerCase().includes(term),
                  );
                  if (match) {
                    chooseSearchOption(itemPath(user.role, match.slug));
                  } else {
                    setSearchError('No matching workspace page.');
                  }
                }}
              >
                <Search size={16} aria-hidden="true" />
                <input
                  id="fg-workspace-search"
                  name="workspace-search"
                  aria-label="Find a workspace page"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={searchOpen && searchOptions.length > 0}
                  aria-controls={searchOpen && searchOptions.length > 0 ? 'fg-page-options' : undefined}
                  aria-activedescendant={searchOpen && searchIndex >= 0 ? `fg-page-option-${searchIndex}` : undefined}
                  placeholder="Find a page"
                  value={search}
                  onFocus={() => setSearchOpen(true)}
                  onClick={() => setSearchOpen(true)}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSearchError('');
                    setSearchIndex(-1);
                    setSearchOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') { setSearchOpen(false); setSearchIndex(-1); }
                    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && searchOptions.length) {
                      event.preventDefault();
                      setSearchOpen(true);
                      setSearchIndex(index => event.key === 'ArrowDown' ? (index + 1) % searchOptions.length : (index <= 0 ? searchOptions.length - 1 : index - 1));
                    }
                  }}
                />
                {searchOpen && searchOptions.length > 0 && <ul id="fg-page-options" className="fg-page-options" role="listbox" aria-label="Workspace pages">
                  {searchOptions.map((option, index) => <li id={`fg-page-option-${index}`} key={option.to} role="option" aria-selected={index === searchIndex} onMouseDown={event => event.preventDefault()} onClick={() => chooseSearchOption(option.to)}>{option.label}</li>)}
                </ul>}
                <span className="sr-only" role="status">
                  {searchError}
                </span>
              </form>
            )}
            <Link
              to="/account/profile"
              className="fg-user-chip"
              aria-label={`Account settings for ${firstName}`}
              title={firstName}
            >
              <ProfileAvatar className="fg-avatar" name={displayName} imageUrl={profileData?.imageUrl} />
              <span className="fg-user-name">{firstName}</span>
            </Link>
          </div>
        </header>
        <main id="main-content" className="fg-content">
          {recovery && <div role="alert"><p>{recovery.message}</p><button type="button" disabled={recovery.loading} onClick={recovery.retry}>{recovery.loading ? 'Reconnecting…' : 'Retry session'}</button></div>}
          <Suspense fallback={<div role="status">Loading page...</div>}><Outlet /></Suspense>
        </main>
        {operational && user.role === 'ADMIN' && (
          <nav className="fg-bottom-nav" aria-label="Mobile quick navigation">
            {[{ to: '/admin/dashboard', label: 'Home', icon: Home }, { to: '/admin/users', label: 'Users', icon: Users }, { to: '/admin/donations', label: 'Donations', icon: Box }, { to: '/admin/deliveries', label: 'Deliveries', icon: Truck }, { to: '/account/profile', label: 'Profile', icon: Settings }].map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === '/admin/dashboard'} className={({ isActive }) => `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`}><Icon size={20} /><span>{label}</span></NavLink>)}
          </nav>
        )}
        {operational && !isDonor && user.role !== 'ADMIN' && (
          <nav className={`fg-bottom-nav ${user.role === 'ORPHANAGE' ? 'fg-bottom-nav--orphanage' : ''}`} aria-label="Mobile quick navigation">
            <NavLink to={homePath(user)} end className={({ isActive }) => `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`}><Home size={20} /><span>Home</span></NavLink>
            {roleBottomLinks.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`}><Icon size={20} /><span>{label}</span></NavLink>)}
            <NavLink to="/account/profile" className={`fg-bottom-nav-item ${onSettingsRoute ? 'is-active' : ''}`}><Settings size={20} /><span>Profile</span></NavLink>
          </nav>
        )}
        {operational && isDonor && (
          <nav className="fg-bottom-nav" aria-label="Mobile quick navigation">
            <NavLink
              to="/donor/dashboard"
              end
              className={({ isActive }) =>
                `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`
              }
            >
              <Home size={20} />
              <span>Home</span>
            </NavLink>
            <NavLink
              to="/donor/requests"
              className={({ isActive }) =>
                `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`
              }
            >
              <ClipboardList size={20} />
              <span>Requests</span>
            </NavLink>
            <NavLink
              to="/donor/create-donation"
              className={({ isActive }) =>
                `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`
              }
            >
              <PlusCircle size={20} />
              <span>Donate</span>
            </NavLink>
            <NavLink
              to="/donor/deliveries"
              className={({ isActive }) =>
                `fg-bottom-nav-item ${isActive ? 'is-active' : ''}`
              }
            >
              <Truck size={20} />
              <span>Track</span>
            </NavLink>
            <NavLink
              to="/account/profile"
              className={`fg-bottom-nav-item ${onSettingsRoute ? 'is-active' : ''}`}
            >
              <Settings size={20} />
              <span>Profile</span>
            </NavLink>
          </nav>
        )}
      </div>
    </div>
  );
}
