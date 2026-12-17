import { beginPermissionOnboarding } from '../pwa/PermissionOnboarding';
import { PolicyConsent } from './PolicyConsent';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { apiError, googleApi, googleDetails, type GoogleNext } from './api';
import { AuthFrame, Field, FormError, showFormError, Submit } from './form';
import { homePath, roleNames, type RegistrationInput } from './contracts';
import { LocationSelector } from './LocationSelector';
import { readGoogleRoute } from './google-route';
import { useAuth } from './store';

export function GoogleOnboarding() {
  const route = readGoogleRoute(useLocation().state);
  const flowId = route?.flowId;
  const user = useAuth((s) => s.user);
  const [context, setContext] = useState<GoogleNext>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setContext(undefined);
    setError('');
    if (flowId)
      void googleApi
        .context(flowId)
        .then((result) => {
          if (active) setContext(result);
        })
        .catch((error: unknown) => {
          if (active) setError(apiError(error).message);
        });
    return () => {
      active = false;
    };
  }, [flowId]);
  if (user) return <Navigate to={homePath(user)} replace />;
  if (!route || !flowId) return <Navigate to="/login" replace />;
  if (context?.step === 'onboard' && !route.role)
    return <Navigate to="/register" state={route} replace />;
  return (
    <AuthFrame
      title={
        context?.step === 'link'
          ? 'Link your Google account'
          : 'Complete your account'
      }
      description={
        context?.step === 'link'
          ? 'Confirm your existing FoodGuard password to use Google with this account.'
          : 'Finish registration to open your account.'
      }
    >
      {!context && !error && <p role="status">Checking Google sign-in…</p>}
      <FormError message={error} />
      {context && <p className="auth-registration-role">{context.email}</p>}
      {context?.step === 'link' && <LinkForm flowId={flowId} />}
      {context?.step === 'onboard' && route.role && (
        <DetailsForm
          key={flowId + route.role}
          flowId={flowId}
          role={route.role}
          displayName={context.displayName}
        />
      )}
      <p className="auth-switch">
        <Link to="/login">Return to sign in</Link>
      </p>
    </AuthFrame>
  );
}
function LinkForm({ flowId }: { flowId: string }) {
  const form = useForm<{ password: string }>({
    defaultValues: { password: '' },
  });
  const navigate = useNavigate();
  return (
    <FormProvider {...form}>
      <form
        onSubmit={form.handleSubmit(async ({ password }) => {
          try {
            const result = await googleApi.link(flowId, password);
            if (result.step === 'authenticated')
              navigate(homePath(result.user), { replace: true });
          } catch (error) {
            form.resetField('password');
            showFormError(form, error, ['password']);
          }
        })}
      >
        <Field
          name="password"
          label="FoodGuard password"
          type="password"
          autoComplete="current-password"
          required
        />
        <FormError message={form.formState.errors.root?.message} />
        <Submit pending={form.formState.isSubmitting}>
          Link account and sign in
        </Submit>
      </form>
    </FormProvider>
  );
}
function DetailsForm({
  flowId,
  role,
  displayName,
}: {
  flowId: string;
  role: RegistrationInput['role'];
  displayName: string;
}) {
  const navigate = useNavigate();
  const form = useForm<z.infer<typeof googleDetails>>({
    resolver: zodResolver(googleDetails),
    defaultValues: { role, displayName, adultContact: '' },
  });
  return (
    <FormProvider {...form}>
      <form
        noValidate
        onSubmit={form.handleSubmit(async (details) => {
          try {
            const result = await googleApi.register(flowId, details);
            if (result.step === 'authenticated') {
              beginPermissionOnboarding(result.user.id);
              navigate(homePath(result.user), { replace: true });
            }
          } catch (error) {
            showFormError(form, error, [
              'displayName',
              'adultContact',
              'servicePoint',
            ]);
          }
        })}
      >
        <div className="auth-registration-role">
          <span>{roleNames[role]} account</span>
          <Link
            to={'/register?role=' + role.toLowerCase()}
            state={{ flowId, role }}
          >
            Change role
          </Link>
        </div>
        <Field
          name="displayName"
          label={role === 'ORPHANAGE' ? 'Organization name' : 'Display name'}
          maxLength={160}
          required
        />
        <Field
          name="adultContact"
          label="Phone Number"
          type="tel"
          inputMode="numeric"
          pattern="[0-9]{7,15}"
          autoComplete="tel"
          maxLength={15}
          required
        />
        <Controller
          control={form.control}
          name="servicePoint"
          render={({ field, fieldState }) => (
            <LocationSelector
                role={role}
              value={field.value}
              address={form.watch('address') ?? ''}
              onAddressChange={address => form.setValue('address', address, { shouldDirty: true })}
              onInvalidate={() => form.setValue('servicePoint', undefined as unknown as z.infer<typeof googleDetails>['servicePoint'], { shouldDirty: true })}
              onChange={field.onChange}
              error={
                fieldState.invalid
                  ? 'Choose a service location before submitting.'
                  : undefined
              }
            />
          )}
        />
        <PolicyConsent {...form.register('policyAccepted')} error={form.formState.errors.policyAccepted?.message} />
        <FormError message={form.formState.errors.root?.message} />
        <Submit pending={form.formState.isSubmitting} disabled={!form.watch('policyAccepted')}>Create account</Submit>
      </form>
    </FormProvider>
  );
}

