import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { apiError, authApi } from './api';
import { useAuth } from './store';
import {
  passwordChangeSchema,
  profileUpdateSchema,
  roleNames,
} from './contracts';
import type { PasswordInput, Profile, ProfileInput } from './contracts';
import { queryClient } from '../lib/query-client';
import {
  Field,
  FormError,
  showFormError,
  Submit,
} from './form';
import { LocationSelector } from './LocationSelector';
import { isOperational } from './contracts';
import { allDeliveries, dashboardSummaryKey } from '../dashboard/data';
import { deliveryApi } from '../volunteer/api';
import { amount, label, localTime, foodApi, foodKeys } from '../food/api';
import { UserRound, MapPin, ShieldCheck, Activity, Pencil, Bell, Shield, LockKeyhole, LogOut } from 'lucide-react';
import './profile.css';
import { ProfileAvatar } from './ProfileAvatar';
import { ProfilePictureEditor } from './ProfilePictureEditor';
import { AppSettings } from '../pwa/Settings';

const profileKey = ['private', 'profile'] as const;
function QueryFailure({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert">
      <p>{apiError(error).message}</p>
      <button className="secondary-button" onClick={retry}>
        Retry
      </button>
    </div>
  );
}
function ProfileActivity({ role, enabled }: { role: 'DONOR' | 'VOLUNTEER' | 'ORPHANAGE'; enabled: boolean }) {
  const donations = useQuery({ queryKey: ['private', 'profile-donations'], queryFn: async () => (await foodApi.list({})).data, enabled: enabled && role === 'DONOR' });
  const deliveries = useQuery({ queryKey: ['private', role, 'profile-history'], queryFn: () => allDeliveries('history'), enabled: enabled && role !== 'DONOR' });
  const donationTotals = useQuery({ queryKey: foodKeys.summary, queryFn: foodApi.summary, enabled: enabled && role === 'DONOR' });
  const deliveryTotals = useQuery({ queryKey: dashboardSummaryKey, queryFn: deliveryApi.summary, enabled: enabled && role !== 'DONOR' });
  if (!enabled) return null;
  const heading = role === 'DONOR' ? 'Donation history' : role === 'VOLUNTEER' ? 'Delivery history' : 'Received donations';
  const path = role === 'DONOR' ? '/donor/history' : role === 'VOLUNTEER' ? '/volunteer/history' : '/orphanage/received';
  return <section className="account-card fg-profile-card fg-profile-activity">
    <div className="fg-profile-card-heading"><Activity size={21} /><h2>{heading}</h2><Link to={path}>View all</Link></div>
    {role === 'DONOR' ? donations.isPending ? <p role="status">Loading donation history…</p> : donations.isError ? <QueryFailure error={donations.error} retry={() => void donations.refetch()} /> : <>
      <div className="fg-profile-impact"><div><strong>{donationTotals.data?.reduce((sum, row) => sum + row.lots, 0) ?? 'Unavailable'}</strong><span>Donations posted</span></div><div><strong>{donationTotals.data?.filter(row => row.status === 'DISTRIBUTED').reduce((sum, row) => sum + row.lots, 0) ?? 'Unavailable'}</strong><span>Distributed donations</span></div></div>
      {donations.data.length ? <ul className="fg-profile-history">{donations.data.slice(0, 3).map(row => <li key={row.id}><span>{row.description}</span><small>{amount(row.quantity, row.unit)} · {label(row.status)}</small></li>)}</ul> : <p>No donations yet.</p>}
    </> : deliveries.isPending ? <p role="status">Loading delivery history…</p> : deliveries.isError ? <QueryFailure error={deliveries.error} retry={() => void deliveries.refetch()} /> : (() => {
      const completed = deliveries.data.filter(row => row.status === 'DELIVERED');
      const rows = role === 'ORPHANAGE' ? completed : deliveries.data;
      return <><div className="fg-profile-impact"><div><strong>{deliveryTotals.data?.completed ?? 'Unavailable'}</strong><span>{role === 'VOLUNTEER' ? 'Completed deliveries' : 'Received donations'}</span></div></div>{rows.length ? <ul className="fg-profile-history">{rows.slice(0, 3).map(row => <li key={row.id}><span>{label(row.category)} · {amount(row.quantity, row.unit)}</span><small>{label(row.status)}</small></li>)}</ul> : <p>No completed activity yet.</p>}</>;
    })()}
  </section>;
}

export function ProfilePage() {
  const user = useAuth((state) => state.user)!;
  const loading = useAuth((state) => state.loading);
  const [signOutError, setSignOutError] = useState<string>();
  const [tab, setTab] = useState<'Profile' | 'Notifications' | 'Privacy' | 'Security'>('Profile');
  const profile = useQuery({ queryKey: profileKey, queryFn: authApi.profile });
  const signOut = () => {
    setSignOutError(undefined);
    void authApi.logout().catch((err: unknown) => setSignOutError(apiError(err).message));
  };
  return <div className="fg-profile-page">
    <header className="fg-profile-heading"><h1>Settings</h1><p>Manage your profile and account preferences.</p></header>
    <div className="fg-settings-layout"><nav className="fg-settings-tabs" aria-label="Settings sections">{([{ name: 'Profile', icon: UserRound }, { name: 'Notifications', icon: Bell }, { name: 'Privacy', icon: Shield }, { name: 'Security', icon: LockKeyhole }] as const).map(({ name, icon: Icon }) => <button type="button" key={name} aria-current={tab === name ? 'page' : undefined} onClick={() => setTab(name)}><Icon size={18} aria-hidden="true" />{name}</button>)}</nav>
    <div className="fg-settings-content">{tab === 'Profile' && (profile.isPending ? <p role="status">Loading profile…</p> : profile.isError ? <QueryFailure error={profile.error} retry={() => void profile.refetch()} /> : <>
      <section className="account-card fg-profile-hero">
        <ProfileAvatar className="fg-profile-avatar" name={profile.data.displayName} imageUrl={profile.data.imageUrl} />
        <div className="fg-profile-identity"><div className="fg-profile-name"><h2>{profile.data.displayName}</h2><span>{roleNames[user.role]}</span></div><p><MapPin size={16} />{profile.data.address || 'Address not provided'}</p><p>{profile.data.adultContact}</p></div>
        <Link className="primary-button fg-profile-edit" to="/account/profile/edit"><Pencil size={16} /> Edit profile</Link>
      </section>
      <div className="fg-profile-grid">
        <section className="account-card fg-profile-card"><div className="fg-profile-card-heading"><UserRound size={21} /><h2>{user.role === 'ORPHANAGE' ? 'Organization information' : 'Personal information'}</h2></div><dl className="fg-profile-details"><div><dt>{user.role === 'ORPHANAGE' ? 'Organization name' : 'Display name'}</dt><dd>{profile.data.displayName}</dd></div><div><dt>{user.role === 'ORPHANAGE' ? 'Contact phone' : 'Phone number'}</dt><dd>{profile.data.adultContact}</dd></div><div><dt>Role</dt><dd>{roleNames[user.role]}</dd></div></dl></section>
        <section className="account-card fg-profile-card"><div className="fg-profile-card-heading"><MapPin size={21} /><h2>{user.role === 'DONOR' ? 'Pickup location' : user.role === 'VOLUNTEER' ? 'Address & service area' : 'Address & location'}</h2></div><dl className="fg-profile-details"><div><dt>Address</dt><dd>{profile.data.address || 'Not provided'}</dd></div><div><dt>Service point</dt><dd>{profile.data.servicePoint.lat}, {profile.data.servicePoint.lng}</dd></div>{user.role === 'VOLUNTEER' && <div><dt>Availability</dt><dd>{profile.data.available ? 'Available' : 'Unavailable'}</dd></div>}{user.role === 'ORPHANAGE' && <div><dt>Receiving capacity</dt><dd>{profile.data.capacities.length ? profile.data.capacities.map(capacity => <div key={capacity.unit}>{capacity.maximum} {capacity.unit.toLowerCase()} ({capacity.reserved} reserved)</div>) : 'Not configured'}</dd></div>}</dl></section>
        <section className="account-card fg-profile-card"><div className="fg-profile-card-heading"><ShieldCheck size={21} /><h2>Account & security</h2></div><dl className="fg-profile-details"><div><dt>Account status</dt><dd>{label(user.approval)}</dd></div>{user.role !== 'ADMIN' && <div><dt>Email verification</dt><dd>{user.verified ? 'Verified' : 'Pending'}</dd></div>}<div><dt>Password</dt><dd><Link to="/account/password">Change password</Link></dd></div>{user.role === 'ADMIN' && <div><dt>Access</dt><dd>Administrator</dd></div>}</dl></section>
        {user.role !== 'ADMIN' && <ProfileActivity role={user.role} enabled={isOperational(user)} />}
        <section className="account-card fg-profile-card fg-session-card"><div className="fg-profile-card-heading"><LogOut size={21} /><h2>Account session</h2></div><p>Sign out of your current FoodGuard session on this browser.</p><button type="button" className="danger-button fg-session-signout" disabled={loading} onClick={signOut}><LogOut size={17} aria-hidden="true" />{loading ? 'Signing out…' : 'Sign out'}</button>{signOutError && <p role="alert" className="error-notice">Sign out failed: {signOutError}</p>}</section>
      </div>
    </>)}
    {tab === 'Notifications' && <AppSettings section="notifications" />}
    {tab === 'Privacy' && <AppSettings section="privacy" />}
    {tab === 'Security' && <div className="fg-profile-grid fg-profile-security"><SessionList /><section className="account-card fg-profile-card"><h2>Password</h2><Link to="/account/password">Change password</Link></section></div>}
    </div></div>
  </div>;
}
export function EditProfilePage() {
  const profile = useQuery({ queryKey: profileKey, queryFn: authApi.profile });
  return (
    <section className="account-card fg-profile-page fg-profile-edit-page">
      <h1>Edit profile</h1>
      <p>Update your profile details and service location.</p>
      {profile.isPending ? (
        <p role="status">Loading profile…</p>
      ) : profile.isError ? (
        <QueryFailure
          error={profile.error}
          retry={() => void profile.refetch()}
        />
      ) : (
        <EditProfileForm profile={profile.data} />
      )}
    </section>
  );
}
function EditProfileForm({ profile }: { profile: Profile }) {
  const user = useAuth((state) => state.user)!;
  const navigate = useNavigate();
  const capacities = (['SERVING', 'KG'] as const).map((unit) => ({
    unit,
    maximum:
      profile.capacities.find((entry) => entry.unit === unit)?.maximum ?? '0',
  }));
  const form = useForm<ProfileInput>({
    resolver: zodResolver(profileUpdateSchema),
    defaultValues: {
      displayName: profile.displayName,
      adultContact: profile.adultContact,
      address: profile.address ?? '',
      servicePoint: profile.servicePoint,
      ...(user.role === 'VOLUNTEER' ? { available: profile.available } : {}),
      ...(user.role === 'ORPHANAGE' ? { capacities } : {}),
    },
  });
  return (
    <FormProvider {...form}>
      <form
        className="fg-profile-form"
        noValidate
        onSubmit={form.handleSubmit(async (input) => {
          try {
            const updated = await authApi.updateProfile(input);
            queryClient.setQueryData(profileKey, updated);
            await queryClient.invalidateQueries({ predicate: query => query.queryKey[0] === 'private' && query.queryKey[1] !== 'current-user' });
            navigate('/account/profile', { replace: true });
          } catch (error) {
            showFormError(form, error, [
              'displayName',
              'adultContact',
              'address',
              'servicePoint.lat',
              'servicePoint.lng',
              'capacities.0.maximum',
              'capacities.1.maximum',
            ]);
          }
        })}
      >
        <ProfilePictureEditor profile={profile} />
        <Field
          name="displayName"
          label="Display name"
          maxLength={160}
          required
        />
        <Field
          name="adultContact"
          label="Indian mobile number"
          type="tel"
          inputMode="numeric"
          pattern="(\+91)?[6-9][0-9]{9}"
          autoComplete="tel"
          maxLength={13}
          required
        />
        <p className="field-hint">To share your phone number during assigned deliveries, enable contact sharing in Settings &gt; Privacy.</p>
        {user.role === 'DONOR' && <p className="field-hint">This is your default pickup address. Each donation keeps its own pickup address; editing a donation does not update your profile.</p>}
        <Controller control={form.control} name="servicePoint" render={({ field, fieldState }) =>
          <LocationSelector role={user.role} value={field.value} onChange={field.onChange}
            address={form.watch('address') ?? ''} onAddressChange={address => form.setValue('address', address, { shouldDirty: true, shouldValidate: true })}
            onInvalidate={() => form.setValue('servicePoint', undefined as unknown as ProfileInput['servicePoint'], { shouldDirty: true })}
            error={fieldState.invalid ? 'Confirm a service location before saving.' : undefined} />} />
        {user.role === 'VOLUNTEER' && (
          <label className="checkbox-field">
            <input type="checkbox" {...form.register('available')} />
            Available to volunteer
          </label>
        )}
        {user.role === 'ORPHANAGE' && (
          <fieldset>
            <legend>Receiving capacity</legend>
            <p className="field-hint">
              Keep servings and kilograms separate. A maximum cannot be below
              reserved capacity.
            </p>
            <Field
              name="capacities.0.maximum"
              label="Maximum servings"
              inputMode="decimal"
              required
            />
            <Field
              name="capacities.1.maximum"
              label="Maximum kilograms"
              inputMode="decimal"
              required
            />
          </fieldset>
        )}
        <FormError message={form.formState.errors.root?.message} />
        <div className="action-row">
          <Submit pending={form.formState.isSubmitting}>Save profile</Submit>
          <Link to="/account/profile">Cancel</Link>
        </div>
      </form>
    </FormProvider>
  );
}
export function ChangePasswordPage() {
  const navigate = useNavigate();
  const form = useForm<PasswordInput>({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  return (
    <section className="account-card">
      <h1>Change password</h1>
      <p className="intro">
        Changing your password signs you out of all sessions.
      </p>
      <FormProvider {...form}>
        <form
          noValidate
          onSubmit={form.handleSubmit(async (input) => {
            try {
              await authApi.changePassword(input);
              navigate('/login', { replace: true });
            } catch (error) {
              showFormError(form, error, ['currentPassword', 'newPassword']);
            }
          })}
        >
          <Field
            name="currentPassword"
            label="Current password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Field
            name="newPassword"
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters."
            required
          />
          <FormError message={form.formState.errors.root?.message} />
          <div className="action-row">
            <Submit pending={form.formState.isSubmitting}>
              Change password and sign out
            </Submit>
            <Link to="/account/profile">Cancel</Link>
          </div>
        </form>
      </FormProvider>
    </section>
  );
}
function SessionList() {
  const sessions = useQuery({
    queryKey: ['private', 'sessions'],
    queryFn: authApi.sessions,
  });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const rows = sessions.data ?? [];
  const sorted = [...rows].sort((a, b) => Number(b.current) - Number(a.current));
  const revoke = async (id: string) => {
    setBusy(true); setError(undefined);
    try {
      if (id === 'others') await authApi.revokeOtherSessions();
      else await authApi.revokeSession(id);
      setConfirming(null); await sessions.refetch();
    } catch (error) { if (useAuth.getState().user) setError(apiError(error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="account-card">
      <h2>Active sessions</h2>
      <p className="field-hint">
        Device details come from the browser at sign-in. Older sessions may have no device or activity information.
      </p>
      {sessions.isPending ? (
        <p role="status">Loading sessions…</p>
      ) : sessions.isError ? (
        <QueryFailure
          error={sessions.error}
          retry={() => void sessions.refetch()}
        />
      ) : sessions.data.length === 0 ? (
        <p>No active sessions.</p>
      ) : (
        <ul className="session-list">
          {(expanded ? sorted : sorted.slice(0, 5)).map((session, index) => (
            <li key={session.id}>
              <span>
                <strong>{session.current ? 'This browser · Current session' : sessionDevice(session.userAgent)}</strong>
                <small>Last activity: {session.lastActivityAt ? localTime(session.lastActivityAt) : 'Unavailable'}</small>
                <small>
                  Expires {localTime(session.expiresAt)}
                </small>
              </span>
              {session.current ? <span className="fg-session-current">Current</span> : confirming === session.id ? (
                <div className="action-row">
                  <button
                    className="danger-button"
                    disabled={busy}
                    onClick={() => void revoke(session.id)}
                  >
                    {busy ? 'Revoking…' : 'Confirm revoke'}
                  </button>
                  <button
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => setConfirming(session.id)}
                  aria-label={`Revoke session ${index + 1}`}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length > 5 && <button className="secondary-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer sessions' : `Show all ${rows.length} sessions`}</button>}
      {rows.some(row => !row.current) && (confirming === 'others' ? <div className="action-row"><button className="danger-button" disabled={busy} onClick={() => void revoke('others')}>Confirm sign out other sessions</button><button className="secondary-button" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button></div> : <button className="secondary-button" disabled={busy} onClick={() => setConfirming('others')}>Sign out all other sessions</button>)}
      {error && (
        <p role="alert" className="error-notice">
          {error}
        </p>
      )}
    </section>
  );
}

function sessionDevice(agent?: string | null) {
  if (!agent) return 'Device information unavailable';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
  const device = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Macintosh/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : 'Unknown device';
  return `${browser} · ${device}`;
}

