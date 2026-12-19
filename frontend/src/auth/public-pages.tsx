import { beginPermissionOnboarding } from '../pwa/PermissionOnboarding';
import { PolicyConsent } from './PolicyConsent';
import { useEffect, useRef, useState } from 'react';
import {
  FormProvider,
  useForm,
  useWatch,
  useFormContext,
  type FieldPath,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Building2,
  Check,
  Eye,
  EyeOff,
  HeartHandshake,
  LockKeyhole,
  Mail,
} from 'lucide-react';
import {
  Link,
  Navigate,
  useNavigate,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { apiError, authApi } from './api';
import { OtpInput } from './OtpInput';
import { useAuth } from './store';
import {
  homePath,
  loginSchema,
  publicRoleSchema,
  passwordSchema,
  registrationSchema,
  roleNames,
} from './contracts';
import type { LoginInput, RegistrationInput } from './contracts';
import { AuthFrame, Field, FormError, MobileNumberField, showFormError, Submit } from './form';
import { GoogleButton } from './GoogleButton';
import { readGoogleRoute } from './google-route';
import { LocationSelector } from './LocationSelector';
import {
  registrationFormSchema,
  type RegistrationFormInput,
} from './registration-schema';

const submitArrow = (
  <span className="auth-submit-arrow">
    <ArrowRight size={17} aria-hidden="true" />
  </span>
);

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
      variant="login"
      title="Welcome back"
      description="Enter your credentials to access your dashboard."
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
            placeholder="you@example.com"
            autoComplete="username"
            icon={<Mail size={17} />}
            required
          />
          <Field
            name="password"
            label="Password"
            type="password"
            placeholder="Enter your password"
            autoComplete="current-password"
            icon={<LockKeyhole size={17} />}
            required
          />
          <div className="auth-forgot-link"><Link to="/forgot-password" state={{ email: form.watch('email') }}>Forgot password?</Link></div>
          <FormError
            message={form.formState.isSubmitting ? undefined : form.formState.errors.root?.message || error || undefined}
          />
          <Submit pending={form.formState.isSubmitting}>
            <span>Sign in</span>
            {submitArrow}
          </Submit>
        </form>
      </FormProvider>
      <GoogleButton />
      <p className="auth-switch">
        New to FoodGuard?{' '}
        <Link to="/register">
          Create an account <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </p>
    </AuthFrame>
  );
}

const roles = [
  {
    role: 'DONOR',
    slug: 'donor',
    Icon: HeartHandshake,
    title: 'Donor',
    description: 'Share surplus food with communities.',
  },
  {
    role: 'ORPHANAGE',
    slug: 'orphanage',
    Icon: Building2,
    title: 'Orphanage',
    description: 'Discover and receive available food donations.',
  },
  {
    role: 'VOLUNTEER',
    slug: 'volunteer',
    Icon: Bike,
    title: 'Volunteer',
    description: 'Help collect and deliver food.',
  },
] as const;

type SignupStage = 'email' | 'code' | 'password';
function SignupVerification({ role, stage, setStage, emailValue, setEmail, retryAt, setRetryAt, onBack, onReady }: {
  role: RegistrationInput['role'];
  stage: SignupStage;
  setStage: (stage: SignupStage) => void;
  emailValue: string;
  setEmail: (email: string) => void;
  retryAt: number;
  setRetryAt: (time: number) => void;
  onBack: () => void;
  onReady: () => void;
}) {
  const [code, setCode] = useState('');
  const [codeInvalid, setCodeInvalid] = useState(false);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [passwordValue, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [error, setError] = useState(() => { const message = sessionStorage.getItem('foodguard-signup-error') ?? ''; sessionStorage.removeItem('foodguard-signup-error'); return message; });
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  async function send() {
    const parsed = registrationSchema.shape.email.safeParse(emailValue);
    if (!parsed.success) { setError('Enter a valid email address.'); setEmailInvalid(true); return; }
    setBusy(true); setError(''); setCodeInvalid(false); setEmailInvalid(false);
    try { await authApi.sendSignupCode(parsed.data); setEmail(parsed.data); setStage('code'); setRetryAt(Date.now() + 60_000); }
    catch (e) { const problem = apiError(e); setError(problem.message); setEmailInvalid(['EMAIL_DISPOSABLE', 'EMAIL_DOMAIN_INVALID', 'VALIDATION_ERROR'].includes(problem.code)); }
    finally { setBusy(false); }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (stage === 'email') { await send(); return; }
    setError('');
    if (stage === 'code' && !/^\d{6}$/.test(code)) { setError('Enter the six-digit code.'); return; }
    if (stage === 'password') {
      const parsed = passwordSchema.safeParse(passwordValue);
      if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Enter a valid password.'); return; }
      if (passwordValue !== confirmation) { setError('Passwords do not match.'); return; }
    }
    setBusy(true);
    try {
      if (stage === 'code') { await authApi.verifySignupCode(code); setCode(''); sessionStorage.setItem('foodguard-signup-verified-email', emailValue); setStage('password'); }
      else { await authApi.setSignupPassword(passwordValue); setPassword(''); setConfirmation(''); sessionStorage.setItem('foodguard-signup-email', emailValue); sessionStorage.removeItem('foodguard-signup-verified-email'); onReady(); }
    } catch (e) { setError(apiError(e).message); if (stage === 'code') setCodeInvalid(true); }
    finally { setBusy(false); }
  }
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  return <AuthFrame variant="signup" title="Create your account" description="Verify your email to join FoodGuard.">
    <div className="auth-registration-role"><span>{roleNames[role]} account</span><button type="button" className="auth-signup-change-role" disabled={busy} onClick={onBack}>Change role</button></div>
    <form className="auth-signup-form" noValidate onSubmit={event => void submit(event)}>
      {stage === 'email' && <div className="form-field"><label htmlFor="signup-email">Email address</label><input id="signup-email" type="email" autoComplete="email" required aria-invalid={emailInvalid} aria-describedby={emailInvalid ? 'signup-error' : undefined} value={emailValue} onChange={event => { setEmail(event.target.value); setEmailInvalid(false); setError(''); }} /></div>}
      {stage === 'code' && <><p className="auth-signup-note">If this address can be used, a six-digit code was sent to <strong>{emailValue}</strong>. It expires after 10 minutes.</p><OtpInput value={code} onChange={value => { setCode(value); setCodeInvalid(false); }} invalid={codeInvalid} disabled={busy} /><div className="auth-signup-actions"><button type="button" disabled={busy || remaining > 0} onClick={() => void send()}>{remaining ? `Resend in ${remaining}s` : 'Resend code'}</button><button type="button" disabled={busy} onClick={() => { sessionStorage.removeItem('foodguard-signup-verified-email'); setStage('email'); setCode(''); setCodeInvalid(false); setError(''); }}>Change email</button></div></>}
      {stage === 'password' && <><p className="auth-signup-note">Create a strong, mixed-character password.</p><div className="form-field"><label htmlFor="signup-password">Password</label><div className="password-field"><input id="signup-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required value={passwordValue} onChange={event => setPassword(event.target.value)} /><button className="password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div><div className="form-field"><label htmlFor="signup-confirm-password">Confirm password</label><div className="password-field"><input id="signup-confirm-password" type={showConfirmation ? 'text' : 'password'} autoComplete="new-password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} /><button className="password-toggle" type="button" aria-label={showConfirmation ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={showConfirmation} onClick={() => setShowConfirmation(!showConfirmation)}>{showConfirmation ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div><div className="auth-signup-actions"><button type="button" disabled={busy} onClick={() => { sessionStorage.removeItem('foodguard-signup-verified-email'); setStage('email'); setPassword(''); setConfirmation(''); setError(''); }}>Start again</button></div></>}
      {error && <p id="signup-error" className="error-notice" role="alert">{error}</p>}
      <button className="primary-button" type="submit" disabled={busy || (stage === 'code' && code.length !== 6)}><span>{busy ? 'Please wait...' : stage === 'email' ? 'Send verification code' : stage === 'code' ? 'Verify code' : 'Continue'}</span>{submitArrow}</button>
    </form>
    <GoogleButton signup role={role} />
    <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
  </AuthFrame>;
}

export function AccountSelectionPage() {
  const google = readGoogleRoute(useLocation().state);
  const [params] = useSearchParams();
  const remembered = publicRoleSchema.safeParse(
    params.get('role')?.toUpperCase(),
  );
  const savedRole = publicRoleSchema.safeParse(sessionStorage.getItem('foodguard-signup-role'));
  const [selected, setSelected] = useState<RegistrationInput['role'] | undefined>(google?.role ?? (remembered.success ? remembered.data : savedRole.success ? savedRole.data : undefined));
  const [verifying, setVerifying] = useState(false);
  const [stage, setStage] = useState<SignupStage>(() => sessionStorage.getItem('foodguard-signup-verified-email') ? 'password' : 'email');
  const [emailValue, setEmail] = useState(() => sessionStorage.getItem('foodguard-signup-verified-email') ?? '');
  const [retryAt, setRetryAt] = useState(0);
  const navigate = useNavigate();
  if (!google && verifying && selected) return <SignupVerification role={selected} stage={stage} setStage={setStage} emailValue={emailValue} setEmail={setEmail} retryAt={retryAt} setRetryAt={setRetryAt} onBack={() => setVerifying(false)} onReady={() => navigate(`/register/${selected.toLowerCase()}`)} />;
  return (
    <AuthFrame
      variant="signup"
      title="Choose your role"
      description="Select how you would like to be part of FoodGuard."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selected) return;
          if (google) navigate('/register/google', { state: { ...google, role: selected } });
          else if (sessionStorage.getItem('foodguard-signup-email')) navigate(`/register/${selected.toLowerCase()}`);
          else setVerifying(true);
        }}
      >
        <fieldset className="auth-role-choices">
          <legend className="auth-visually-hidden">
            Your role in FoodGuard
          </legend>
          {roles.map((item) => (
            <label
              key={item.role}
              className={`auth-role-choice ${selected === item.role ? 'is-selected' : ''}`}
            >
              <input
                type="radio"
                name="role"
                value={item.role}
                checked={selected === item.role}
                onChange={() => { setSelected(item.role); sessionStorage.setItem('foodguard-signup-role', item.role); }}
              />
              <span className="auth-role-icon">
                <item.Icon size={24} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <span className="auth-role-description">
                <strong>{item.title}</strong>
                <span>{item.description}</span>
              </span>
              <span className="auth-role-radio" aria-hidden="true">
                {selected === item.role && <Check size={12} />}
              </span>
            </label>
          ))}
        </fieldset>
        <button className="primary-button" type="submit" disabled={!selected}>
          <span>Continue</span>
          {submitArrow}
        </button>
      </form>
      {!google && <GoogleButton signup role={selected} />}
      <p className="auth-switch">
        Already part of FoodGuard?{' '}
        <Link to="/login">
          Sign in <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </p>
    </AuthFrame>
  );
}

export function RegistrationPage() {
  const { role: routeRole } = useParams();
  const role = publicRoleSchema.safeParse(routeRole?.toUpperCase());
  if (!role.success) return <Navigate to="/register" replace />;
  if (!sessionStorage.getItem('foodguard-signup-email')) return <Navigate to={`/register?role=${role.data.toLowerCase()}`} replace />;
  return <RegistrationForm key={role.data} role={role.data} />;
}

const stepLabels = ['Account', 'Details', 'Location', 'Review'];
const stepFields: FieldPath<RegistrationFormInput>[][] = [
  ['email', 'password', 'confirmPassword'],
  ['displayName', 'adultContact'],
  ['servicePoint'],
];

function RegistrationLocation() {
  const { control, setValue, formState } =
    useFormContext<RegistrationFormInput>();
  const value = useWatch({ control, name: 'servicePoint' });
  const address = useWatch({ control, name: 'address' });
  const errors = formState.errors.servicePoint;
  return (
    <LocationSelector
      role={useFormContext<RegistrationFormInput>().getValues('role')}
      value={value}
      address={address ?? ''}
      onAddressChange={address => setValue('address', address, { shouldDirty: true })}
      onInvalidate={() => setValue('servicePoint', undefined as unknown as RegistrationFormInput['servicePoint'], { shouldDirty: true })}
      error={
        errors
          ? 'Choose a service location on the map before continuing.'
          : undefined
      }
      onChange={(location) => {
        setValue('address', location.address, { shouldDirty: true });
        setValue('servicePoint', location.point, { shouldValidate: true, shouldDirty: true });
      }}
    />
  );
}

function RegistrationForm({ role }: { role: RegistrationInput['role'] }) {
  const navigate = useNavigate();
  const [duplicate, setDuplicate] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const emailCheck = useRef(0);
  const [step, setStep] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useForm<RegistrationFormInput>({
    resolver: zodResolver(registrationFormSchema),
    defaultValues: {
      role,
      email: sessionStorage.getItem('foodguard-signup-email') ?? '',
      password: 'Verified-Password1!',
      confirmPassword: 'Verified-Password1!',
      displayName: '',
      adultContact: '',
    },
    shouldUnregister: false,
  });
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (step > 0) heading.current?.focus();
  }, [step]);
  async function checkEmail() {
    const value = form.getValues('email');
    const check = ++emailCheck.current;
    if (!registrationSchema.shape.email.safeParse(value).success) return;
    setCheckingEmail(true);
    try {
      const available = await authApi.emailAvailable(value);
      if (check !== emailCheck.current || value !== form.getValues('email')) return;
      setDuplicate(!available);
      if (!available) form.setError('email', { type: 'duplicate', message: 'An account with this email already exists.' });
      else if (form.getFieldState('email').error?.type === 'duplicate') form.clearErrors('email');
    } catch (error) {
      if (check === emailCheck.current) form.setError('root', { message: apiError(error).message });
    } finally {
      if (check === emailCheck.current) setCheckingEmail(false);
    }
  }
  async function next() {
    if (moving || checkingEmail || duplicate) return;
    setMoving(true);
    try {
      const valid = await form.trigger(stepFields[step], { shouldFocus: true });
      if (
        step === 0 &&
        form.getValues('password') !== form.getValues('confirmPassword')
      ) {
        form.setError(
          'confirmPassword',
          { message: 'Passwords do not match.' },
          { shouldFocus: true },
        );
        return;
      }
      if (valid) setStep((value) => value + 1);
    } finally {
      setMoving(false);
    }
  }
  async function register(input: RegistrationFormInput) {
    // Explicit allowlist: confirmation and UI step state never enter the strict API contract.
    const payload = registrationSchema.parse({
      email: input.email,
      password: input.password,
      role: input.role,
      displayName: input.displayName,
      adultContact: input.adultContact,
      servicePoint: input.servicePoint,
      address: input.address,
      policyAccepted: input.policyAccepted,
    });
    try {
      const result = await authApi.register(payload);
      sessionStorage.removeItem('foodguard-signup-email'); sessionStorage.removeItem('foodguard-signup-role'); beginPermissionOnboarding(result.user.id); navigate(homePath(result.user), { replace: true });
    } catch (error) {
      if (apiError(error).code === 'VERIFICATION_REQUIRED' || apiError(error).code === 'EMAIL_EXISTS') {
        sessionStorage.removeItem('foodguard-signup-email');
        sessionStorage.setItem('foodguard-signup-error', apiError(error).message);
        navigate('/register', { replace: true });
        return;
      }
      showFormError(form, error, [
        'email',
        'password',
        'displayName',
        'adultContact',
        'servicePoint.lat',
        'servicePoint.lng',
      ]);
      if (
        form.getFieldState('email').error ||
        form.getFieldState('password').error
      )
        setStep(0);
      else if (
        form.getFieldState('displayName').error ||
        form.getFieldState('adultContact').error
      )
        setStep(1);
      else if (
        form.getFieldState('servicePoint').error ||
        form.getFieldState('servicePoint.lat').error ||
        form.getFieldState('servicePoint.lng').error
      )
        setStep(2);
    }
  }
  return (
    <AuthFrame
      variant="signup"
      title="Create your account"
      description="Join a community making food distribution more responsible."
    >
      <div className="auth-registration-role">
        <span>{roleNames[role]} account</span>
        <Link to={`/register?role=${role.toLowerCase()}`}>Change role</Link>
      </div>
        <>
          <ol
            className="auth-registration-progress"
            aria-label="Registration progress"
          >
            {stepLabels.map((label, index) => (
              <li
                key={label}
                aria-current={index === step ? 'step' : undefined}
                className={index <= step ? 'is-reached' : ''}
              >
                <span>
                  {index < step ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
                <small>{label}</small>
              </li>
            ))}
          </ol>
          <FormProvider {...form}>
            <form
              noValidate
              onSubmit={(event) => {
                if (step < 3) {
                  event.preventDefault();
                  void next();
                } else
                  void form.handleSubmit(register, (errors) => {
                    if (
                      errors.email ||
                      errors.password ||
                      errors.confirmPassword
                    )
                      setStep(0);
                    else if (errors.displayName || errors.adultContact)
                      setStep(1);
                    else if (errors.servicePoint) setStep(2);
                  })(event);
              }}
            >
              <div className="auth-step-body" key={step}>
                <h2 ref={heading} tabIndex={-1}>
                  {
                    [
                      'Your account details',
                      'A little about you',
                      'Where you make a difference',
                      'Review your details',
                    ][step]
                  }
                </h2>
                {step === 0 && (
                  <>
                    <Field
                      name="email"
                      label="Email address"
                      type="email"
                      onBlur={() => void checkEmail()}
                      onChange={() => { emailCheck.current++; setCheckingEmail(false); setDuplicate(false); if (form.getFieldState('email').error?.type === 'duplicate') form.clearErrors('email'); }}
                      placeholder="you@example.com"
                      autoComplete="email"
                      icon={<Mail size={17} />}
                      required
                    />
                    <Field
                      name="password"
                      label="Password"
                      type="password"
                      placeholder="Create a password"
                      autoComplete="new-password"
                      icon={<LockKeyhole size={17} />}
                      required
                    />
                    <Field
                      name="confirmPassword"
                      label="Confirm password"
                      type="password"
                      placeholder="Re-enter your password"
                      autoComplete="new-password"
                      icon={<LockKeyhole size={17} />}
                      required
                    />
                  </>
                )}
                {step === 1 && (
                  <>
                    <p className="auth-step-explanation">
                      Use your own or your organization’s details. Do not enter children’s personal information.
                    </p>
                    <Field
                      name="displayName"
                      label="Display name"
                      floating
                      autoComplete={
                        role === 'VOLUNTEER' ? 'name' : 'organization'
                      }
                      placeholder={
                        role === 'ORPHANAGE'
                          ? 'Your organization’s name'
                          : 'Your name or organization'
                      }
                      hint={
                        role === 'ORPHANAGE'
                          ? 'The name of your receiving organization.'
                          : 'Your name or the organization you represent.'
                      }
                      maxLength={160}
                      required
                    />
                    <MobileNumberField name="adultContact" />
                  </>
                )}
                {step === 2 && <RegistrationLocation />}
                {step === 3 && (
                  <>
                    <p className="auth-step-explanation">
                      Check your details before creating your account.
                    </p>
                    <dl className="auth-registration-review">
                      <div>
                        <dt>Account type</dt>
                        <dd>{roleNames[role]}</dd>
                      </div>
                      <div>
                        <dt>Email address</dt>
                        <dd>{form.getValues('email')}</dd>
                      </div>
                      <div>
                        <dt>Display name</dt>
                        <dd>{form.getValues('displayName')}</dd>
                      </div>
                      <div>
                        <dt>Phone Number</dt>
                        <dd>{form.getValues('adultContact')}</dd>
                      </div>
                      <div>
                        <dt>Service location</dt>
                        <dd>
                          <Check size={14} aria-hidden="true" /> Selected on map
                        </dd>
                      </div>
                    </dl>
                    <PolicyConsent {...form.register('policyAccepted')} error={form.formState.errors.policyAccepted?.message} />
                  </>
                )}
              </div>
              <FormError message={form.formState.errors.root?.message} />
              <div className="auth-step-actions">
                {step > 1 && (
                  <button
                    type="button"
                    className="auth-step-back"
                    disabled={form.formState.isSubmitting}
                    onClick={() => setStep((value) => value - 1)}
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    Back
                  </button>
                )}
                {step < 3 ? (
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={moving || checkingEmail || duplicate}
                  >
                    <span>Continue</span>
                    {submitArrow}
                  </button>
                ) : (
                  <Submit pending={form.formState.isSubmitting} disabled={!form.watch('policyAccepted') || duplicate || checkingEmail}>
                    <span>Create account</span>
                    {submitArrow}
                  </Submit>
                )}
              </div>
            </form>
          </FormProvider>
          {step === 0 && <GoogleButton signup role={role} />}
          <p className="auth-switch">
            Already have an account?{' '}
            <Link to="/login">
              Sign in <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </p>
        </>
    </AuthFrame>
  );
}

