import { useEffect, useState } from 'react';
import { BellRing, HandHeart, LocateFixed, LockKeyhole, Navigation, ShieldCheck } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { accountClient } from '../auth/api';
import { useAuth } from '../auth/store';
import { enablePush } from './push';
import './permissions.css';

const key = (id: string) => `foodguard-permission-onboarding-${id}`;
export function beginPermissionOnboarding(id: string) {
  try { if (!localStorage.getItem(key(id))) localStorage.setItem(key(id), 'pending'); } catch { /* Storage may be unavailable. */ }
}
export function requestLocation(): Promise<string> {
  if (!window.isSecureContext || !navigator.geolocation) return Promise.resolve('Location is unavailable in this browser.');
  return new Promise(resolve => navigator.geolocation.getCurrentPosition(
    () => resolve('Location access granted.'),
    error => resolve(error.code === 1 ? 'Location access was denied or dismissed. Check browser settings to change it.' : 'Location is unavailable right now.'),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
  ));
}
export function PermissionOnboarding() {
  const user = useAuth(s => s.user);
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [contact, setContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    try { setOpen(!!user && localStorage.getItem(key(user.id)) === 'pending' && !location.pathname.startsWith('/register')); } catch { setOpen(false); }
  }, [user, location.key, location.pathname]);
  if (!open || !user) return null;
  const finish = () => { try { localStorage.setItem(key(user.id), 'done'); } catch { /* Continue without storage. */ } setOpen(false); };
  const allow = async () => {
    setBusy(true);
    // Both browser requests begin in the click handler, before any asynchronous work.
    const gps = requestLocation();
    const push = enablePush().then(() => 'Notifications enabled.').catch((error: unknown) => error instanceof Error ? error.message : 'Notifications unavailable.');
    const consent = contact ? accountClient.patch('/me/contact-consent', { consent: true }).then(() => '').catch(() => 'Contact consent could not be saved; update it in Settings.') : Promise.resolve('');
    const results = await Promise.all([gps, push, consent]);
    setMessage(results.filter(Boolean).join(' '));
    setBusy(false);
  };
  return <div className="fg-permission-overlay" role="dialog" aria-modal="true" aria-labelledby="permission-title">
    <section className="fg-permission-sheet">
      <div className="fg-permission-content">
      <div className="fg-permission-brand"><HandHeart size={22} /> FoodGuard</div>
      <h1 id="permission-title">Enable permissions</h1>
      <p className="fg-permission-intro">Get the best FoodGuard experience.</p>
      <div className="fg-permission-list">
        <div><span><Navigation /></span><section><h2>Location access</h2><p>Find nearby food and accurate pickup addresses.</p></section></div>
        <div><span><BellRing /></span><section><h2>Push notifications</h2><p>Get donation, delivery and safety updates.</p></section></div>
        {user.role === 'VOLUNTEER' && <div><span><LocateFixed /></span><section><h2>Live delivery tracking</h2><p>Share location during deliveries; control it in Active Delivery.</p></section></div>}
        <div className="fg-permission-contact"><span><ShieldCheck /></span><section><h2>Contact sharing</h2><p id="permission-contact-description">Share my number for delivery calls and WhatsApp.</p></section><button type="button" className="fg-permission-switch" role="switch" aria-label="Share my phone number with authorized delivery participants" aria-describedby="permission-contact-description" aria-checked={contact} disabled={busy} onClick={() => setContact(!contact)}><span aria-hidden="true"><span /></span></button></div>
      </div>
      <p className="fg-permission-privacy"><LockKeyhole size={14} /> Manage permissions anytime in Settings.</p>
      {message && <p className="fg-permission-message" role="status">{message}</p>}
      </div>
      <div className="fg-permission-actions">
      {message ? <button className="fg-permission-primary" onClick={finish}>Continue</button> : <button className="fg-permission-primary" disabled={busy} onClick={() => void allow()}>{busy ? 'Checking permissions…' : 'Allow permissions & continue'}</button>}
      <button className="fg-permission-later" disabled={busy} onClick={finish}>Maybe later</button>
      </div>
    </section>
  </div>;
}
