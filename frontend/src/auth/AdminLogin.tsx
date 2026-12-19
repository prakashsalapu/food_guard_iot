import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { authApi } from './api';
import { homePath, loginSchema } from './contracts';
import type { LoginInput } from './contracts';
import { AuthFrame, Field, FormError, showFormError, Submit } from './form';
import { useAuth } from './store';

export function AdminLogin() {
  const navigate = useNavigate();
  const user = useAuth(state => state.user);
  const sessionError = useAuth(state => state.error);
  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  if (user?.role === 'ADMIN') return <Navigate to={homePath(user)} replace />;
  return <AuthFrame title="Administrator sign in" description="Access FoodGuard administration with your provisioned account.">
    <div className="fg-admin-login-mark"><ShieldCheck size={20} /> Restricted workspace</div>
    <FormProvider {...form}><form noValidate onSubmit={form.handleSubmit(async input => {
      try {
        await authApi.login(input);
        const current = useAuth.getState().user;
        if (current?.role === 'ADMIN') navigate('/admin/dashboard', { replace: true });
        else if (current) navigate('/unauthorized', { replace: true });
      } catch (error) { showFormError(form, error, ['email', 'password']); }
    })}>
      <Field name="email" label="Admin email" type="email" autoComplete="username" icon={<Mail size={17} />} required />
      <Field name="password" label="Password" type="password" autoComplete="current-password" icon={<LockKeyhole size={17} />} required />
      <FormError message={form.formState.errors.root?.message || sessionError || undefined} />
      <Submit pending={form.formState.isSubmitting}>Sign in to administration</Submit>
    </form></FormProvider>
    <p className="auth-switch"><Link to="/login">Participant sign in</Link></p>
  </AuthFrame>;
}
