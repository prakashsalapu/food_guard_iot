import { useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useFormContext } from 'react-hook-form';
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
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <AuthLayout title={title} description={description}>
      {children}
    </AuthLayout>
  );
}
export function Field({
  name,
  label,
  hint,
  icon,
  type = 'text',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  name: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
}) {
  const { register, getFieldState, formState } = useFormContext();
  const error = getFieldState(name, formState).error;
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  const id = `field-${name}`;
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <div
        className={
          [
            isPassword ? 'password-field' : '',
            icon ? 'auth-input-with-icon' : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
      >
        {icon && (
          <span className="auth-input-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <input
          {...register(name, type === 'number' ? { valueAsNumber: true } : {})}
          {...props}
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
