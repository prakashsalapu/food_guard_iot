import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { apiError, authApi } from './api';
import { loginSchema, passwordSchema } from './contracts';
import { AuthFrame, Field, FormError, Submit } from './form';
import { OtpInput } from './OtpInput';
import { useAuth } from './store';

const passwords = z.object({ password: passwordSchema, confirmation: z.string() })
  .refine(value => value.password === value.confirmation, { path: ['confirmation'], message: 'Passwords do not match.' });
type Passwords = z.infer<typeof passwords>;

export function ForgotPasswordPage() {
  const location = useLocation();
  const user = useAuth(state => state.user);
  const emailEdited = useRef(false);
  const [stage, setStage] = useState<'email' | 'code' | 'password' | 'success'>('email');
  const [email, setEmail] = useState(() => user?.email ?? (typeof location.state?.email === 'string' ? location.state.email : ''));
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const form = useForm<Passwords>({ resolver: zodResolver(passwords), defaultValues: { password: '', confirmation: '' } });
  useEffect(() => {
    if (!user || user.email) return;
    let active = true;
    void authApi.currentUser().then(current => {
      if (active && !emailEdited.current && current.email) setEmail(current.email);
    }).catch(() => {});
    return () => { active = false; };
  }, [user?.id, user?.email]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  async function send() {
    const parsed = loginSchema.shape.email.safeParse(email);
    if (!parsed.success) { setError('Enter a valid email address.'); setEmailInvalid(true); return; }
    setBusy(true); setError(''); setInvalid(false); setEmailInvalid(false);
    try {
      await authApi.sendResetCode(parsed.data);
      setEmail(parsed.data); setCode(''); setStage('code');
      const time = Date.now(); setNow(time); setRetryAt(time + 60_000);
    } catch (failure) { const problem = apiError(failure); setError(problem.message); setEmailInvalid(['EMAIL_DISPOSABLE', 'EMAIL_DOMAIN_INVALID', 'VALIDATION_ERROR'].includes(problem.code)); }
    finally { setBusy(false); }
  }
  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return;
    setBusy(true); setError(''); setInvalid(false);
    try { await authApi.verifyResetCode(code); setCode(''); setStage('password'); }
    catch (failure) { setError(apiError(failure).message); setInvalid(true); }
    finally { setBusy(false); }
  }
  async function reset(values: Passwords) {
    setBusy(true); setError('');
    try { await authApi.completePasswordReset(values.password); form.reset(); setStage('success'); }
    catch (failure) {
      const problem = apiError(failure);
      if (problem.details?.some(detail => detail.field === 'password')) form.setError('password', { message: problem.message });
      else setError(problem.message);
    }
    finally { setBusy(false); }
  }
  const title = stage === 'success' ? 'Password reset' : stage === 'password' ? 'Create a new password' : stage === 'code' ? 'Check your email' : 'Forgot your password?';
  const description = stage === 'success' ? 'Your password has been updated.' : stage === 'password' ? 'Create a strong, mixed-character password.' : stage === 'code' ? 'If an eligible account exists, a code has been sent to that email address.' : 'Enter your email address and we’ll help you reset your password.';
  return <AuthFrame variant="recovery" title={title} description={description}>
    {stage === 'email' && <form className="auth-signup-form" noValidate onSubmit={event => { event.preventDefault(); void send(); }}>
      <div className="form-field"><label htmlFor="reset-email">Email address</label><input id="reset-email" type="email" autoComplete="email" required aria-invalid={emailInvalid} value={email} onChange={event => { emailEdited.current = true; setEmail(event.target.value); setEmailInvalid(false); setError(''); }} /></div>
      <FormError message={error} /><Submit pending={busy}>Send OTP</Submit>
    </form>}
    {stage === 'code' && <form className="auth-signup-form" onSubmit={event => void verify(event)}>
      <p className="auth-signup-note">Enter the six-digit code. It expires after 10 minutes.</p>
      <OtpInput value={code} onChange={value => { setCode(value); setInvalid(false); }} invalid={invalid} disabled={busy} />
      <div className="auth-signup-actions"><button type="button" disabled={busy || remaining > 0} onClick={() => void send()}>{remaining ? `Resend in ${remaining}s` : 'Resend code'}</button><button type="button" disabled={busy} onClick={() => { setStage('email'); setCode(''); setError(''); setInvalid(false); }}>Change email</button></div>
      <FormError message={error} /><Submit pending={busy} disabled={code.length !== 6}>Verify code</Submit>
    </form>}
    {stage === 'password' && <FormProvider {...form}><form className="auth-signup-form" onSubmit={form.handleSubmit(reset)}>
      <Field name="password" label="New password" type="password" autoComplete="new-password" required />
      <Field name="confirmation" label="Confirm password" type="password" autoComplete="new-password" required />
      <FormError message={error} /><Submit pending={busy}>Reset password</Submit>
    </form></FormProvider>}
    {stage === 'success' && <Link className="primary-button" to="/login">Sign in</Link>}
    {stage !== 'success' && <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>}
  </AuthFrame>;
}
