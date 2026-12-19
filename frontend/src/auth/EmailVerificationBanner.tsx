import { useState } from 'react';
import { MailCheck, ShieldCheck } from 'lucide-react';
import { apiError, authApi } from './api';
import './email-verification.css';

export function EmailVerificationBanner() {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function send() {
    setBusy(true); setMessage('');
    try { await authApi.sendAccountCode(); setSent(true); setMessage('A code was sent to your account email.'); }
    catch (error) { setMessage(apiError(error).message); }
    finally { setBusy(false); }
  }
  async function verify(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try { await authApi.verifyAccountCode(code); }
    catch (error) { setMessage(apiError(error).message); }
    finally { setBusy(false); }
  }
  return <main className="verify-screen">
    <section className="verify-window" aria-labelledby="verify-title" aria-describedby="verify-description">
      <div className="verify-brand"><span><ShieldCheck size={18} /></span> FoodGuard</div>
      <div className="verify-icon"><MailCheck size={30} strokeWidth={1.7} /></div>
      <p className="verify-eyebrow">ACCOUNT SECURITY</p>
      <h1 id="verify-title">Verify your email</h1>
      <p id="verify-description" className="verify-description">Confirm your email address to continue to your FoodGuard account.</p>
      {!sent ? <button type="button" className="verify-primary" disabled={busy} onClick={() => void send()}>{busy ? 'Sending code…' : 'Send verification code'}</button> :
        <form onSubmit={event => void verify(event)}>
          <label className="verify-label" htmlFor="account-verification-code">Verification code</label>
          <input id="account-verification-code" className="verify-input" value={code} onChange={event => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" required autoFocus />
          <p className="verify-hint">Enter the 6-digit code sent to your account email.</p>
          <button className="verify-primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Verify and continue'}</button>
          <button className="verify-link" type="button" disabled={busy} onClick={() => void send()}>Resend code</button>
        </form>}
      {message && <p className={`verify-message${message === 'Please wait Server is Busy!' ? ' verify-message-error' : ''}`} role="status">{message}</p>}
      <div className="verify-footer">Wrong account? <button type="button" disabled={busy} onClick={() => { void authApi.logout().catch(error => setMessage(apiError(error).message)); }}>Sign out</button></div>
    </section>
  </main>;
}
