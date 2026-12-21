import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { accountClient } from '../auth/api';
import { disablePush, enablePush, pushConfigured, pushOptedIn } from './push';
import { requestLocation } from './PermissionOnboarding';
import { notificationSoundEnabled, setNotificationSound, unlockNotificationAudio } from './notification-sound';

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let prompt: InstallPrompt | null = null;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt = event as InstallPrompt; window.dispatchEvent(new Event('foodguard-install-ready')); });
window.addEventListener('appinstalled', () => { prompt = null; window.dispatchEvent(new Event('foodguard-install-ready')); });
export function AppSettings({ section }: { section: 'notifications' | 'privacy' }) {
  const [available, setAvailable] = useState(!!prompt);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(() => pushOptedIn());
  const [soundEnabled, setSoundEnabled] = useState(notificationSoundEnabled);
  useEffect(() => {
    const update = () => setSoundEnabled(notificationSoundEnabled());
    window.addEventListener('storage', update);
    window.addEventListener('foodguard-notification-sound-change', update);
    return () => { window.removeEventListener('storage', update); window.removeEventListener('foodguard-notification-sound-change', update); };
  }, []);
  const [locationStatus, setLocationStatus] = useState('Checking');
  const [notificationStatus, setNotificationStatus] = useState('Checking');
  const [permissionRevision, setPermissionRevision] = useState(0);
  useEffect(() => {
    let active = true; let permission: PermissionStatus | undefined;
    const refresh = () => {
      setPushEnabled(pushOptedIn());
      setNotificationStatus(!('Notification' in window) ? 'Unsupported' : Notification.permission === 'default' ? 'prompt' : Notification.permission);
      if (!window.isSecureContext || !navigator.geolocation) { setLocationStatus('Unsupported'); return; }
      if (!navigator.permissions?.query) { setLocationStatus('Unknown'); return; }
      void navigator.permissions.query({ name: 'geolocation' }).then(result => { if (!active) return; if (permission) permission.onchange = null; permission = result; setLocationStatus(result.state); result.onchange = () => { if (active) setLocationStatus(result.state); }; }).catch(() => { if (active) setLocationStatus('Unknown'); });
    };
    refresh(); window.addEventListener('focus', refresh);
    return () => { active = false; if (permission) permission.onchange = null; window.removeEventListener('focus', refresh); };
  }, [permissionRevision]);
  useEffect(() => {
    const ready = () => setAvailable(!!prompt);
    const installed = () => { prompt = null; setAvailable(false); setMessage('FoodGuard is installed.'); };
    window.addEventListener('foodguard-install-ready', ready);
    window.addEventListener('appinstalled', installed);
    ready();
    return () => { window.removeEventListener('foodguard-install-ready', ready); window.removeEventListener('appinstalled', installed); };
  }, []);
  const consent = useQuery({ queryKey: ['private', 'contact-consent'], queryFn: async () => (await accountClient.get('/me/contact-consent')).data.data as { consent: boolean } });
  const change = useMutation({ mutationFn: (value: boolean) => accountClient.patch('/me/contact-consent', { consent: value }), onSuccess: () => consent.refetch() });
  const push = async (enabled: boolean) => {
    setBusy(true);
    try { if (enabled) await enablePush(); else await disablePush(); setMessage(enabled ? 'Push notifications enabled on this device.' : 'Push notifications disabled on this device.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to update notifications.'); }
    finally { setPushEnabled(pushOptedIn()); setNotificationStatus(!('Notification' in window) ? 'Unsupported' : Notification.permission === 'default' ? 'prompt' : Notification.permission); setBusy(false); }
  };
  return <section className="account-card fg-profile-card">
    <div className="fg-settings-card-heading"><h2>{section === 'notifications' ? 'Notification preferences' : 'Privacy settings'}</h2><p>{section === 'notifications' ? 'Manage notifications on this device.' : 'Manage how your contact information is shared.'}</p></div>
    {section === 'notifications' && <>
    {available ? <button className="secondary-button" onClick={async () => { const request = prompt; if (!request) return; prompt = null; setAvailable(false); try { await request.prompt(); await request.userChoice; } catch { setMessage('Unable to open the install prompt. Please use your browser menu.'); } }}>Install FoodGuard</button>
      : <p>Install FoodGuard from your browser menu. On iPhone or iPad, use Safari: Share → Add to Home Screen. Availability depends on your browser.</p>}
<label className="fg-settings-row"><span><strong>Push notifications on this device</strong><br />Browser permission: {notificationStatus}. {notificationStatus === 'denied' && 'Change this in your browser settings.'}</span><input className="fg-settings-switch" type="checkbox" role="switch" checked={pushEnabled && notificationStatus === 'granted'} disabled={busy || !pushConfigured || notificationStatus === 'Unsupported' || (notificationStatus === 'denied' && !pushEnabled)} onChange={event => void push(event.target.checked)} /></label>
    <label className="fg-settings-row"><span><strong>Notification sound</strong><br />Play a short chime for new updates and a warning for critical food safety alerts while FoodGuard is open. Background sounds follow your device settings. Allow browser notifications to hear sounds.</span><input className="fg-settings-switch" type="checkbox" role="switch" checked={soundEnabled} disabled={busy} onChange={event => {
      const value = event.target.checked;
      if (value) unlockNotificationAudio(true);
      setBusy(true);
      void setNotificationSound(value).then(() => { setSoundEnabled(value); setMessage(value ? 'Notification sound enabled on this device.' : 'Notification sound disabled on this device.'); }).catch(() => setMessage('Unable to save notification sound. Please try again.')).finally(() => setBusy(false));
    }} /></label>
    {!pushConfigured && <p>Push notifications are not configured. Your notification inbox remains available.</p>}
    </>}
    {section === 'privacy' && <div className="fg-settings-row"><span><strong>Location on this device</strong><br />Browser permission: {locationStatus}. {locationStatus === 'denied' || locationStatus === 'granted' ? 'Change access in your browser or device settings.' : locationStatus === 'Unknown' ? 'This browser cannot report its permission state.' : 'Enable location for nearby results and delivery tracking.'}</span><button className="secondary-button" disabled={busy || locationStatus === 'Checking' || locationStatus === 'Unsupported' || locationStatus === 'denied' || locationStatus === 'granted'} onClick={async () => { setBusy(true); try { setMessage(await requestLocation()); } finally { setBusy(false); setPermissionRevision(value => value + 1); } }}>{busy ? 'Checking location…' : locationStatus === 'granted' ? 'Location allowed' : 'Allow location'}</button></div>}
    {section === 'privacy' && consent.data && <label className="fg-settings-row"><span>I agree to share my phone number for calls and WhatsApp with authorized participants during active deliveries.</span><input className="fg-settings-switch" type="checkbox" role="switch" checked={consent.data.consent} disabled={change.isPending} onChange={event => change.mutate(event.target.checked)} /></label>}
    {section === 'privacy' && (consent.isError || change.isError) && <p role="alert">Unable to update contact sharing. Please try again.</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
export function OfflineNotice() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return online ? null : <p role="status" style={{ padding: 12, background: '#faf8ef', color: '#15552f', margin: 0 }}>You are offline. Displayed information may be out of date. Reconnect before making changes.</p>;
}


