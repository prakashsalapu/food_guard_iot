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
export function ProfilePage() {
  const user = useAuth((state) => state.user)!;
  const loading = useAuth((state) => state.loading);
  const [signOutError, setSignOutError] = useState<string>();
  const profile = useQuery({ queryKey: profileKey, queryFn: authApi.profile });
  const signOut = () => {
    setSignOutError(undefined);
    void authApi
      .logout()
      .catch((err: unknown) => setSignOutError(apiError(err).message));
  };
  return (
    <div className="fg-settings-stack">
      <div className="fg-page-header">
        <p className="fg-eyebrow">Account</p>
        <h1>Settings</h1>
        <p>Manage your FoodGuard profile, security, sessions and sign-out.</p>
      </div>
      <section className="account-card">
        <h2>Your profile</h2>
        <p className="intro">Your account details are private.</p>
        {profile.isPending ? (
          <p role="status">Loading profile…</p>
        ) : profile.isError ? (
          <QueryFailure
            error={profile.error}
            retry={() => void profile.refetch()}
          />
        ) : (
          <>
            <dl className="profile-details">
              <dt>Display name</dt>
              <dd>{profile.data.displayName}</dd>
              <dt>Role</dt>
              <dd>{roleNames[user.role]}</dd>
              <dt>Adult contact</dt>
              <dd>{profile.data.adultContact}</dd>
              <dt>Address</dt>
              <dd>{profile.data.address || 'Not provided'}</dd>
              <dt>Service point</dt>
              <dd>
                {profile.data.servicePoint.lat}, {profile.data.servicePoint.lng}
              </dd>
              <dt>Email verification</dt>
              <dd>{user.verified ? 'Verified' : 'Pending'}</dd>
              <dt>Account</dt>
              <dd>{user.approval === 'SUSPENDED' ? 'Suspended' : 'Active'}</dd>
              {user.role === 'VOLUNTEER' && (
                <>
                  <dt>Availability</dt>
                  <dd>
                    {profile.data.available ? 'Available' : 'Unavailable'}
                  </dd>
                </>
              )}
              {user.role === 'ORPHANAGE' && (
                <>
                  <dt>Receiving capacity</dt>
                  <dd>
                    {profile.data.capacities.length
                      ? profile.data.capacities.map((capacity) => (
                          <div key={capacity.unit}>
                            {capacity.maximum} {capacity.unit.toLowerCase()} (
                            {capacity.reserved} reserved)
                          </div>
                        ))
                      : 'Not configured'}
                  </dd>
                </>
              )}
            </dl>
            <div className="action-row">
              <Link className="primary-button" to="/account/profile/edit">
                Edit profile
              </Link>
              <Link className="secondary-button" to="/account/password">
                Change password
              </Link>
            </div>
          </>
        )}
      </section>
      <SessionList />
      <section className="account-card fg-settings-signout">
        <h2>Account session</h2>
        <p className="intro">
          Sign out of your current FoodGuard session on this browser.
        </p>
        <div className="action-row">
          <button
            type="button"
            className="danger-button"
            disabled={loading}
            onClick={signOut}
          >
            {loading ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
        {signOutError && (
          <p role="alert" className="error-notice">
            Sign out failed: {signOutError}
          </p>
        )}
      </section>
    </div>
  );
}
export function EditProfilePage() {
  const profile = useQuery({ queryKey: profileKey, queryFn: authApi.profile });
  return (
    <section className="account-card">
      <h1>Edit profile</h1>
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
        noValidate
        onSubmit={form.handleSubmit(async (input) => {
          try {
            const updated = await authApi.updateProfile(input);
            queryClient.setQueryData(profileKey, updated);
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
        <Field
          name="displayName"
          label="Display name"
          maxLength={160}
          required
        />
        <Field
          name="adultContact"
          label="Adult contact"
          maxLength={160}
          required
        />
        <Field
          name="address"
          label="Address (optional)"
          maxLength={500}
          autoComplete="street-address"
        />
        <Controller control={form.control} name="servicePoint" render={({ field, fieldState }) =>
          <LocationSelector role={user.role} value={field.value} onChange={field.onChange}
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
            hint="At least 12 characters; at most 72 UTF-8 bytes."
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
  return (
    <section className="account-card">
      <h2>Active sessions</h2>
      <p className="field-hint">
        The API provides expiry times only. Revoking your current session signs
        you out.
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
          {sessions.data.map((session, index) => (
            <li key={session.id}>
              <span>
                Session {index + 1}
                <small>
                  Expires {new Date(session.expiresAt).toLocaleString()}
                </small>
              </span>
              {confirming === session.id ? (
                <div className="action-row">
                  <button
                    className="danger-button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(undefined);
                      try {
                        await authApi.revokeSession(session.id);
                        setConfirming(null);
                        await sessions.refetch();
                      } catch (error) {
                        if (useAuth.getState().user)
                          setError(apiError(error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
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
      {error && (
        <p role="alert" className="error-notice">
          {error}
        </p>
      )}
    </section>
  );
}
