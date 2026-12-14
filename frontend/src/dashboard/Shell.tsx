import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronsLeft,
  HeartHandshake,
  LogOut,
  Menu,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { apiError, authApi } from '../auth/api';
import { Notifications } from './Notifications';
import { homePath, isOperational, roleNames } from '../auth/contracts';
import type { User } from '../auth/contracts';
import { useAuth } from '../auth/store';
import {
  itemPath,
  navigation,
  overviewIcon as OverviewIcon,
} from './navigation';

export function DashboardShell({ user }: { user: User }) {
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const loading = useAuth((state) => state.loading);
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [searchError, setSearchError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const operational = isOperational(user);
  const items = operational ? navigation[user.role] : [];
  const active = items.find(
    (item) => location.pathname.split('/')[2] === item.slug,
  );
  const title =
    active?.label ??
    (location.pathname.startsWith('/orphanage/donations/')
      ? 'Donation details'
      : location.pathname.startsWith('/account/profile')
        ? 'Profile'
        : location.pathname === '/account/password'
          ? 'Change password'
          : location.pathname === '/account/status'
            ? 'Account status'
            : 'Overview');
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
        aria-label={operational ? 'Overview' : 'Account status'}
        title={operational ? 'Dashboard' : 'Account status'}
        end
        className={({ isActive }) =>
          `fg-nav-item ${isActive ? 'is-active' : ''}`
        }
      >
        <OverviewIcon size={18} />
        <span>{operational ? 'Overview' : 'Account status'}</span>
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
        aria-label="Profile"
        title="Profile"
        className={({ isActive }) =>
          `fg-nav-item ${isActive ? 'is-active' : ''}`
        }
      >
        <UserRound size={18} />
        <span>Profile</span>
      </NavLink>
    </>
  );
  const signOut = () => {
    setError(undefined);
    void authApi
      .logout()
      .catch((err: unknown) => setError(apiError(err).message));
  };
  return (
    <div
      className={`fg-shell ${collapsed ? 'is-collapsed' : ''}`}
      key={user.id}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="fg-sidebar">
        <Link to={homePath(user)} className="fg-logo">
          <span>
            <HeartHandshake size={21} />
          </span>
          <strong>FoodGuard</strong>
        </Link>
        <nav aria-label="Workspace navigation">{nav}</nav>
        <div className="fg-sidebar-footer">
          <span className="fg-role-dot" />
          <span>{roleNames[user.role]} workspace</span>
        </div>
        <button className="fg-sidebar-logout" disabled={loading} onClick={signOut}><LogOut size={18} /><span>Sign out</span></button>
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
          <span className="brand">
            <HeartHandshake size={21} /> FoodGuard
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
              <span>{roleNames[user.role]}</span>
              <span aria-hidden="true">/</span>
              <strong>{title}</strong>
            </nav>
          </div>
          <div className="fg-top-actions">
            {operational && <Notifications />}
            {operational && <form className="fg-page-search" role="search" onSubmit={(event) => {
              event.preventDefault();
              const match = items.find((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()) && search.trim());
              if (match) { navigate(itemPath(user.role, match.slug)); setSearch(''); setSearchError(''); }
              else setSearchError('No matching workspace page.');
            }}><Search size={16} aria-hidden="true" /><input aria-label="Find a workspace page" placeholder="Find a page" value={search} onChange={(event) => { setSearch(event.target.value); setSearchError(''); }} list="fg-page-options" /><datalist id="fg-page-options">{items.map((item) => <option value={item.label} key={item.slug} />)}</datalist><span className="sr-only" role="status">{searchError}</span></form>}
            <details className="fg-profile-menu">
              <summary aria-label="Account menu">
                <span className="fg-avatar">
                  {roleNames[user.role].slice(0, 1)}
                </span>
                <span className="fg-profile-role">{roleNames[user.role]}</span>
                <ChevronDown size={15} />
              </summary>
              <div className="fg-menu">
                <Link to="/account/profile">
                  <UserRound size={16} /> Your profile
                </Link>
                <Link to="/account/profile/edit"><UserRound size={16} /> Edit profile</Link>
                <Link to="/account/password"><UserRound size={16} /> Change password</Link>
                <button disabled={loading} onClick={signOut}>
                  <LogOut size={16} />
                  {loading ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </details>
            <button
              className="fg-signout text-button"
              disabled={loading}
              onClick={signOut}
            >
              {loading ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </header>
        <main id="main-content" className="fg-content">
          {error && (
            <p className="error-notice" role="alert">
              Sign out failed: {error}
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
