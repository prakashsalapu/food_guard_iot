import { useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useController, useFormContext } from 'react-hook-form';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { apiError } from './api';
import { AuthLayout } from './AuthLayout';

export function showFormError<T extends FieldValues>(
  form: UseFormReturn<T>,
  error: unknown,
  fields: readonly string[],
) {
  const problem = apiError(error);
  form.setError('root', { message: problem.message });
  for (const detail of problem.details ?? []) {
    if (fields.includes(detail.field))
      form.setError(detail.field as Path<T>, { message: detail.message });
  }
}
export function AuthFrame({
  title,
  description,
  children,
  variant,
}: {
  title: string;
  description: string;
  children: ReactNode;
  variant?: 'login' | 'signup' | 'recovery';
}) {
  return (
    <AuthLayout title={title} description={description} variant={variant}>
      {children}
    </AuthLayout>
  );
}
export function Field({
  name,
  label,
  hint,
  icon,
  floating = false,
  type = 'text',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  name: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  floating?: boolean;
}) {
  const { register, getFieldState, formState } = useFormContext();
  const error = getFieldState(name, formState).error;
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  const id = `field-${name}`;
  const registration = register(name, type === 'number' ? { valueAsNumber: true } : {});
  return (
    <div className={`form-field${floating ? ' fg-floating-field' : ''}`}>
      {!floating && <label htmlFor={id}>{label}</label>}
      <div
        className={
          [
            isPassword ? 'password-field' : '',
            icon ? 'auth-input-with-icon' : '',
            floating ? 'fg-floating-control' : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
      >
        {floating && <label htmlFor={id}>{label}</label>}
        {icon && (
          <span className="auth-input-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <input
          {...registration}
          {...props}
          onBlur={(event) => { void registration.onBlur(event); props.onBlur?.(event); }}
          onChange={(event) => { void registration.onChange(event); props.onChange?.(event); }}
          id={id}
          type={isPassword && visible ? 'text' : type}
          aria-invalid={!!error}
          aria-describedby={
            [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
              .filter(Boolean)
              .join(' ') || undefined
          }
        />
        {isPassword && (
          <button
            className="password-toggle"
            type="button"
            onClick={() => setVisible(!visible)}
            aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            aria-pressed={visible}
          >
            {visible ? (
              <EyeOff size={18} aria-hidden="true" />
            ) : (
              <Eye size={18} aria-hidden="true" />
            )}
          </button>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {String(error.message)}
        </p>
      )}
    </div>
  );
}
export function MobileNumberField({ name, disabled = false }: { name: string; disabled?: boolean }) {
  const { control } = useFormContext();
  const { field, fieldState } = useController({ name, control });
  const value = typeof field.value === 'string' ? field.value : '';
  const hasPrefix = value.startsWith('+91');
  const id = `field-${name}`;
  return (
    <div className="form-field fg-phone-field">
      <div className={`fg-phone-control${fieldState.invalid ? ' is-invalid' : ''}${disabled ? ' is-disabled' : ''}`}>
        <label htmlFor={id}>Mobile Number</label>
        <span className="fg-phone-prefix" aria-label="India country code plus 91">
          <svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><path fill="#ff9933" d="M0 0h24v5.33H0z" /><path fill="#fff" d="M0 5.33h24v5.34H0z" /><path fill="#138808" d="M0 10.67h24V16H0z" /><circle cx="12" cy="8" r="1.7" fill="none" stroke="#000080" strokeWidth=".65" /><circle cx="12" cy="8" r=".4" fill="#000080" /></svg>
          <span>+91</span>
        </span>
        <input ref={field.ref} id={id} name={field.name} type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} required disabled={disabled} value={hasPrefix ? value.slice(3) : value} onBlur={field.onBlur} onChange={event => field.onChange((hasPrefix ? '+91' : '') + event.target.value.replace(/\D/g, '').slice(0, 10))} aria-invalid={fieldState.invalid} aria-describedby={fieldState.error ? `${id}-error` : undefined} />
      </div>
      {fieldState.error && <p id={`${id}-error`} className="field-error">{String(fieldState.error.message)}</p>}
    </div>
  );
}
export function FormError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="error-notice">
      {message}
    </p>
  ) : null;
}
export function Submit({
  pending,
  disabled = false,
  children,
}: {
  pending: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button className="primary-button" type="submit" disabled={pending || disabled}>
      {pending ? 'Please wait…' : children}
    </button>
  );
}
export function ServicePointFields() {
  return (
    <fieldset>
      <legend>Service location</legend>
      <p className="field-hint">
        Enter your organization or service area coordinates. This does not
        enable live GPS sharing.
      </p>
      <div className="form-grid">
        <Field
          name="servicePoint.lat"
          label="Latitude"
          type="number"
          step="any"
          min="-90"
          max="90"
          required
        />
        <Field
          name="servicePoint.lng"
          label="Longitude"
          type="number"
          step="any"
          min="-180"
          max="180"
          required
        />
      </div>
    </fieldset>
  );
}
