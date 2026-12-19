import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin } from 'lucide-react';
import { z } from 'zod';
import { authTransport } from './api';
import { pointSchema, type Role } from './contracts';
import './location-picker.css';

export type ServiceLocation = z.infer<typeof pointSchema>;
export type ResolvedLocation = { address: string; point: ServiceLocation };
type Selection = { address: string; point?: ServiceLocation; resolved: boolean };
const LocationMap = lazy(() => import('./LocationMap'));
const resultSchema = z.object({ address: z.string().trim().min(1).max(500), point: pointSchema, reliable: z.boolean().optional() });
export function LocationSelector({ value, onChange, onInvalidate, error, role, address = '', onAddressChange, addressLabel = 'Address' }: {
  value?: ServiceLocation;
  onChange: (location: ResolvedLocation) => void;
  onInvalidate?: () => void;
  error?: string;
  role?: Role;
  address?: string;
  onAddressChange?: (address: string) => void;
  addressLabel?: string;
}) {
  const [selection, setSelection] = useState<Selection>(() => ({ address, point: value, resolved: !!value && !!address.trim() }));
  const [results, setResults] = useState<z.infer<typeof resultSchema>[]>([]);
  const [message, setMessage] = useState('');
  const [accuracy, setAccuracy] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [open, setOpen] = useState(!value || !address.trim());
  const [fullscreen, setFullscreen] = useState(false);
  const [lookup, setLookup] = useState(false);
  const version = useRef(0);
  const interacted = useRef(false);
  useEffect(() => () => { version.current++; }, []);
  useEffect(() => {
    if (interacted.current && open) return;
    setSelection({ address, point: value, resolved: !!value && !!address.trim() });
    if (value && address.trim()) setOpen(false);
    else if (value && !address.trim()) { setOpen(true); onInvalidate?.(); }
  }, [value?.lat, value?.lng, address, open]);
  useEffect(() => {
    if (!lookup || selection.address.trim().length < 3) { setResults([]); return; }
    const request = version.current;
    const timer = window.setTimeout(() => {
      void authTransport.post('/location/search', { text: selection.address.trim().slice(0, 200) }).then(response => {
        if (request !== version.current) return;
        const found = z.array(resultSchema).parse(response.data.data);
        setResults(found);
        setMessage(found.length ? 'Choose a matching address, then confirm the location.' : 'No matching address found. Choose a point on the map.');
      }).catch(() => { if (request === version.current) { setResults([]); setMessage('Address search is unavailable. Choose a point on the map and try again.'); } });
    }, 700);
    return () => clearTimeout(timer);
  }, [selection.address, lookup]);
  function adjusted(point: ServiceLocation) {
    interacted.current = true;
    const request = ++version.current;
    onInvalidate?.();
    setSelection(previous => ({ address: previous.address, point, resolved: false }));
    setAccuracy(undefined); setResults([]); setLookup(false); setResolving(true); setBusy(false);
    setMessage('Finding the address for the selected location…');
    void authTransport.post('/location/reverse', point).then(response => {
      if (request !== version.current) return;
      const found = z.object({ address: z.string().trim().min(1).max(500) }).parse(response.data.data).address;
      setSelection({ address: found, point, resolved: true });
      onAddressChange?.(found);
      setMessage('Check the address and confirm the location.');
    }).catch(() => {
      if (request === version.current) setMessage('Could not resolve an address for this location. Please select the point again or search for an address.');
    }).finally(() => { if (request === version.current) setResolving(false); });
  }
  function locate() {
    if (!window.isSecureContext) { setMessage('Location requires HTTPS or localhost.'); return; }
    if (!navigator.geolocation) { setMessage('This browser does not support location access.'); return; }
    interacted.current = true;
    const request = ++version.current;
    onInvalidate?.(); setSelection(previous => ({ ...previous, point: undefined, resolved: false }));
    setResults([]); setLookup(false); setResolving(false); setBusy(true); setOpen(true); setMessage('Finding your current location…');
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== version.current) return;
      setBusy(false);
      const { latitude, longitude, accuracy: metres } = position.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) { setMessage('The device returned an invalid location.'); return; }
      adjusted({ lat: latitude, lng: longitude });
      setAccuracy(Number.isFinite(metres) && metres >= 0 ? metres : undefined);
    }, failure => { if (request !== version.current) return; setBusy(false); setMessage(failure.code === 1 ? 'Location permission was denied.' : failure.code === 3 ? 'Location request timed out.' : 'Location is unavailable.'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  const confirm = () => {
    if (!selection.point || !selection.resolved || resolving || busy || !selection.address.trim()) return;
    ++version.current;
    onChange({ address: selection.address, point: selection.point });
    setOpen(false); setFullscreen(false); setResults([]); setLookup(false); setMessage('');
  };
  return <div className="fg-location-picker">
    {onAddressChange && <label>{addressLabel}<input value={selection.address} maxLength={500} autoComplete="street-address" onChange={event => {
      const text = event.target.value; interacted.current = true; ++version.current;
      setSelection({ address: text, point: undefined, resolved: false }); onAddressChange(text); onInvalidate?.();
      setAccuracy(undefined); setResults([]); setResolving(false); setBusy(false); setLookup(true); setOpen(true); setMessage('Choose an address or a map location to confirm.');
    }} placeholder="Building, street, area and city" /></label>}
    {onAddressChange && <small>Address search uses Geoapify.</small>}
    {results.length > 0 && <ul className="fg-location-results" aria-label="Suggested addresses">{results.map(result => <li key={`${result.address}-${result.point.lat}-${result.point.lng}`}><button type="button" onClick={() => {
      interacted.current = true; ++version.current; onInvalidate?.();
      setSelection({ address: result.address, point: result.point, resolved: true }); onAddressChange?.(result.address);
      setResults([]); setLookup(false); setResolving(false); setBusy(false); setAccuracy(undefined); setOpen(true); setMessage('Check the address and confirm the location.');
    }}>{result.address}</button></li>)}</ul>}
    {!open && value && selection.resolved && selection.address === address && selection.point?.lat === value.lat && selection.point?.lng === value.lng && <p className="fg-location-confirmed"><MapPin size={16} /> Location confirmed <button type="button" onClick={() => { interacted.current = true; setOpen(true); setSelection({ address, point: value, resolved: true }); }}>Change</button></p>}
    {open && <div className={fullscreen ? 'fg-location-expanded' : undefined}>
      <div className="fg-location-toolbar"><button type="button" onClick={locate} disabled={busy}><LocateFixed size={17} /> {busy ? 'Finding location…' : 'Use my current location'}</button><button type="button" onClick={() => setFullscreen(!fullscreen)}>{fullscreen ? 'Exit fullscreen' : 'Fullscreen map'}</button></div>
      <Suspense fallback={<p role="status">Loading map…</p>}><LocationMap value={selection.point} onChange={adjusted} /></Suspense>
      {accuracy !== undefined && <p>Estimated GPS accuracy: {Math.round(accuracy)} metres. Adjust the pin if needed.</p>}
      {selection.point && <button className="primary-button fg-location-confirm" type="button" disabled={!selection.resolved || resolving || busy} onClick={confirm}>Confirm {role === 'DONOR' ? 'pickup' : 'location'}</button>}
    </div>}
    {message && <p role="status">{message}</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}
