import { forwardRef, useId } from 'react';
import type { InputHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import './auth.css';

export const PolicyConsent = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { error?: string }>(
  function PolicyConsent({ error, ...input }, ref) {
    const errorId = useId();
    return <div className="auth-policy-consent">
      <label className="auth-policy-consent-label">
        <input {...input} ref={ref} type="checkbox" required aria-invalid={!!error} aria-describedby={error ? errorId : undefined} />
        <span>I agree to FoodGuard&apos;s <Link to="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</Link> and acknowledge the <Link to="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.</span>
      </label>
      {error && <p id={errorId} role="alert" className="auth-policy-consent-error">{error}</p>}
    </div>;
  },
);
