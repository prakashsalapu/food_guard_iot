import { lazy, Suspense, useState } from 'react';
import { Check, MapPin, Navigation } from 'lucide-react';
import type { z } from 'zod';
import type { pointSchema, Role } from './contracts';

export type ServiceLocation = z.infer<typeof pointSchema>;
const DEVICE_ACCURACY_TARGET_M = 5;
const LocationMap = lazy(() => import('./LocationMap'));
const purpose: Record<'DONOR' | 'ORPHANAGE' | 'VOLUNTEER', string> = {
  DONOR: 'Choose your usual food pickup location.',
  ORPHANAGE: 'Choose your receiving organization’s actual location.',
  VOLUNTEER: 'Choose the area where you can volunteer.',
};

export function LocationPermission({ role, onMap, busy, onLocate }: {
  role?: Role;
  onMap: () => void;
  busy: boolean;
  onLocate: () => void;
}) {
  return <div className="auth-location-permission">
    <Navigation size={25} aria-hidden="true" />
    <h3>ENABLE LOCATION ACCESS</h3>
    <p>Allow FoodGuard to access your location to discover nearby food donations and coordinate deliveries.</p>
    <p>{role && role !== 'ADMIN' ? purpose[role] : 'Choose your service location.'} Your device may be elsewhere, so check the point before saving.</p>
    <button className="primary-button" type="button" onClick={onLocate} disabled={busy}>{busy ? 'Finding your location…' : 'USE MY CURRENT LOCATION'}</button>
    <button className="auth-location-open" type="button" onClick={onMap}>CHOOSE LOCATION ON MAP</button>
  </div>;
}

export function LocationSelector({ value, onChange, error, role }: {
  value?: ServiceLocation;
  onChange: (point: ServiceLocation) => void;
  error?: string;
  role?: Role;
}) {
  const [draft, setDraft] = useState<ServiceLocation | undefined>(value);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [accuracy, setAccuracy] = useState<number>();
  const [denied, setDenied] = useState(false);
  function locate() {
    if (!window.isSecureContext) { setMessage('Location requires HTTPS or localhost. Choose a location on the map.'); return; }
    if (!navigator.geolocation) { setMessage('This browser does not support location access. Choose a location on the map.'); return; }
    if (denied) { setMessage('Location permission was denied. Change browser permissions or choose a location on the map.'); return; }
    setBusy(true);
    setMessage('Finding your location…');
    navigator.geolocation.getCurrentPosition(position => {
      setBusy(false);
      const { latitude, longitude, accuracy } = position.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        setMessage('The browser returned an invalid location. Choose a location on the map.'); return;
      }
      if (!Number.isFinite(accuracy) || accuracy < 0) {
        setMessage('The browser did not provide a usable accuracy estimate. Choose a location on the map.'); return;
      }
      setDraft({ lat: latitude, lng: longitude });
      setAccuracy(accuracy);
      setOpen(true);
      setMessage(accuracy <= DEVICE_ACCURACY_TARGET_M
        ? 'Location detected. Check the point, then confirm it.'
        : 'Device location is less precise than 5 metres. Try again or choose the point manually on the map.');
    }, failure => {
      setBusy(false);
      if (failure.code === 1) setDenied(true);
      setMessage(failure.code === 1 ? 'Location permission was denied. Choose a location on the map.' :
        failure.code === 3 ? 'Location request timed out. Try again or choose a location on the map.' :
          'Your location is unavailable. Try again or choose a location on the map.');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  return <div className="auth-location-picker">
    <LocationPermission role={role} busy={busy} onLocate={locate} onMap={() => { setDraft(value); setAccuracy(undefined); setOpen(true); }} />
    {message && <p role="status" className="auth-location-feedback">{message}</p>}
    {open && <div id="auth-location-map"><Suspense fallback={<p role="status">Loading location map…</p>}><LocationMap value={draft} onChange={point => { setDraft(point); setAccuracy(undefined); }} /></Suspense></div>}
    {open && draft && <div className="auth-location-actions">
      {accuracy !== undefined && <p>Device accuracy approximately {Math.round(accuracy)} metres. The target is 5 metres or better.</p>}
      <button className="primary-button" type="button" disabled={accuracy !== undefined && accuracy > DEVICE_ACCURACY_TARGET_M} onClick={() => { onChange(draft); setOpen(false); setMessage('Service location confirmed.'); }}>Confirm Location</button>
      <button className="auth-step-back" type="button" onClick={() => { setDraft(undefined); setAccuracy(undefined); }}>Change Location</button>
    </div>}
    {open && <button className="auth-step-back" type="button" onClick={() => { setOpen(false); setDraft(value); setAccuracy(undefined); }}>Close map</button>}
    <p className={`auth-location-status ${value ? 'has-location' : ''}`} role="status">
      {value ? <Check size={16} aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}
      {value ? 'Service location confirmed. You can change it before submitting.' : 'No location confirmed. A service location is required.'}
    </p>
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}
