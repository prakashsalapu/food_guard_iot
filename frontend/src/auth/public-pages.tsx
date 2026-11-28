import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { HeartHandshake, Building2, Bike, ArrowRight } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { authApi } from './api';
import { useAuth } from './store';
import {
  homePath,
  loginSchema,
  publicRoleSchema,
  registrationSchema,
  roleNames,
} from './contracts';
import type { LoginInput, RegistrationInput } from './contracts';
import {
  AuthFrame,
  Field,
  FormError,
  ServicePointFields,
  showFormError,
  Submit,
} from './form';

export function LoginPage() {
  const navigate = useNavigate();
  const { user, error } = useAuth();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  if (user) return <Navigate to={homePath(user)} replace />;
  return (
    <AuthFrame
      title="Welcome back"
      description="Sign in to your FoodGuard account."
    >
      <FormProvider {...form}>
        <form
          noValidate
          onSubmit={form.handleSubmit(async (input) => {
            try {
              await authApi.login(input);
              const current = useAuth.getState().user;
              if (current) navigate(homePath(current), { replace: true });
            } catch (error) {
              showFormError(form, error, ['email', 'password']);
            }
          })}
        >
          <Field
            name="email"
            label="Email address"
            type="email"
            autoComplete="username"
            required
          />
          <Field
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
          />
          <FormError
            message={form.formState.errors.root?.message || error || undefined}
          />
          <Submit pending={form.formState.isSubmitting}>Sign in</Submit>
        </form>
      </FormProvider>
      <p className="auth-link">
        New to FoodGuard? <Link to="/register">Choose an account type</Link>
      </p>
      <p className="field-hint">
        Email verification and password reset are not yet available. New
        accounts remain pending review.
      </p>
    </AuthFrame>
  );
}
export function AccountSelectionPage() {
  return (
    <AuthFrame
      title="Join FoodGuard"
      description="Choose how you would like to contribute. Every participant completes an account review."
    >
      <div className="role-options">
        {(
          [
            [
              'donor',
              HeartHandshake,
              'Donor',
              'Share surplus food from your organization.',
            ],
            [
              'orphanage',
              Building2,
              'Orphanage',
              'Coordinate food requests and receipt for your organization.',
            ],
            [
              'volunteer',
              Bike,
              'Volunteer',
              'Help transport donations in your community.',
            ],
          ] as const
        ).map(([path, Icon, title, description]) => (
          <Link to={`/register/${path}`} className="role-option" key={path}>
            <Icon aria-hidden="true" />
            <span>
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        ))}
      </div>
      <p className="field-hint">
        Administrator accounts are provisioned separately.
      </p>
    </AuthFrame>
  );
}
export function RegistrationPage() {
  const { role: routeRole } = useParams();
  const role = publicRoleSchema.safeParse(routeRole?.toUpperCase());
  if (!role.success) return <Navigate to="/register" replace />;
  return <RegistrationForm key={role.data} role={role.data} />;
}
function RegistrationForm({ role }: { role: RegistrationInput['role'] }) {
  const [notice, setNotice] = useState<string | null>(null);
  const form = useForm<RegistrationInput>({
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      role,
      email: '',
      password: '',
      displayName: '',
      adultContact: '',
    },
  });
  return (
    <AuthFrame
      title={`Register as ${roleNames[role].toLowerCase()}`}
      description="Use an adult contact and your organization's service location. Do not enter children's personal information."
    >
      {notice ? (
        <div role="status">
          <h2>Registration received</h2>
          <p>{notice}</p>
          <p>
            Email verification and approval are required before operational
            access. Verification delivery is not yet available.
          </p>
          <Link className="primary-button" to="/login">
            Go to sign in
          </Link>
        </div>
      ) : (
        <FormProvider {...form}>
          <form
            noValidate
            onSubmit={form.handleSubmit(async (input) => {
              try {
                const result = await authApi.register(input);
                setNotice(result.message);
                form.reset();
              } catch (error) {
                showFormError(form, error, [
                  'email',
                  'password',
                  'displayName',
                  'adultContact',
                  'servicePoint.lat',
                  'servicePoint.lng',
                ]);
              }
            })}
          >
            <Field
              name="displayName"
              label="Display name"
              autoComplete="organization"
              maxLength={160}
              required
            />
            <Field
              name="adultContact"
              label="Adult contact"
              hint="An adult contact name and phone number or email."
              maxLength={160}
              required
            />
            <Field
              name="email"
              label="Email address"
              type="email"
              autoComplete="username"
              required
            />
            <Field
              name="password"
              label="Password"
              type="password"
              autoComplete="new-password"
              hint="At least 12 characters; at most 72 UTF-8 bytes."
              required
            />
            <ServicePointFields />
            <FormError message={form.formState.errors.root?.message} />
            <Submit pending={form.formState.isSubmitting}>
              Create account
            </Submit>
          </form>
        </FormProvider>
      )}
      <p className="auth-link">
        <Link to="/register">Choose a different account type</Link>
      </p>
    </AuthFrame>
  );
}
