import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin } from 'lucide-react';
import { z } from 'zod';
import { authTransport } from './api';
import { pointSchema, type Role } from './contracts';
import './location-picker.css';

export type ServiceLocation = z.infer<typeof pointSchema>;
const LocationMap = lazy(() => import('./LocationMap'));
const resultSchema = z.object({ address: z.string(), point: pointSchema, reliable: z.boolean().optional() });
export function LocationSelector({ value, onChange, onInvalidate, error, role, address = '', onAddressChange, addressLabel = 'Address' }: {
  value?: ServiceLocation;
  onChange: (point: ServiceLocation) => void;
  onInvalidate?: () => void;
  error?: string;
  role?: Role;
  address?: string;
  onAddressChange?: (address: string) => void;
  addressLabel?: string;
}) {
  const [draft, setDraft] = useState<ServiceLocation | undefined>(value);
  const [search, setSearch] = useState(address);
  const [results, setResults] = useState<z.infer<typeof resultSchema>[]>([]);
  const [message, setMessage] = useState('');
  const [accuracy, setAccuracy] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!value);
  const [fullscreen, setFullscreen] = useState(false);
  const [lookup, setLookup] = useState(false);
  const [reverseAddress, setReverseAddress] = useState('');
  const version = useRef(0);
  const addressRef = useRef(address);
  const interacted = useRef(false);
  const source = useRef<'saved' | 'search' | 'manual'>('saved');
  addressRef.current = address;
  useEffect(() => { if (value && !interacted.current) { setDraft(value); setSearch(address); setOpen(false); } }, [value?.lat, value?.lng]);
  useEffect(() => { if (!open) { setDraft(value); setSearch(address); } }, [value?.lat, value?.lng, address, open]);
  useEffect(() => {
    if (!lookup || search.trim().length < 3) { setResults([]); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      void authTransport.post('/location/search', { text: search.trim().slice(0, 200) }).then(response => {
        if (!active) return;
        const found = z.array(resultSchema).parse(response.data.data);
        setResults(found);
        if (found.length === 1 && found[0].reliable) { source.current = 'search'; setDraft(found[0].point); setMessage('Address located. Check the pin and confirm.'); }
        else setMessage(found.length ? 'Choose the matching address, or adjust the pin.' : 'No matching address found. Adjust the pin manually.');
      }).catch(() => { if (active) { setResults([]); setMessage('Address search is unavailable. You can choose a point on the map.'); } });
    }, 700);
    return () => { active = false; clearTimeout(timer); };
  }, [search, lookup]);
  function adjusted(point: ServiceLocation) {
    interacted.current = true; source.current = 'manual'; onInvalidate?.();
    setDraft(point); setAccuracy(undefined); setResults([]); setLookup(false); setReverseAddress('');
    const request = ++version.current;
    void authTransport.post('/location/reverse', point).then(response => {
      if (request !== version.current) return;
      const found = z.object({ address: z.string().min(1) }).parse(response.data.data).address;
      setReverseAddress(found);
      if (!addressRef.current.trim()) { onAddressChange?.(found); setSearch(found); }
    }).catch(() => { if (request === version.current) setMessage('Address lookup unavailable. Check the address and pin.'); });
  }
  function locate() {
    if (!window.isSecureContext) { setMessage('Location requires HTTPS or localhost.'); return; }
    if (!navigator.geolocation) { setMessage('This browser does not support location access.'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(position => {
      setBusy(false);
      const { latitude, longitude, accuracy: metres } = position.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) { setMessage('The device returned an invalid location.'); return; }
      adjusted({ lat: latitude, lng: longitude });
      setAccuracy(Number.isFinite(metres) && metres >= 0 ? metres : undefined);
      setMessage('Check the location and adjust the pin if needed.');
      setOpen(true);
    }, failure => { setBusy(false); setMessage(failure.code === 1 ? 'Location permission was denied.' : failure.code === 3 ? 'Location request timed out.' : 'Location is unavailable.'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  const confirm = (point: ServiceLocation, selectedAddress?: string) => {
    ++version.current;
    if (selectedAddress && !address.trim()) { onAddressChange?.(selectedAddress); setSearch(selectedAddress); }
    onChange(point); setDraft(point); setOpen(false); setFullscreen(false); setResults([]); setLookup(false); setMessage('Location confirmed.');
  };
  return <div className="fg-location-picker">
    {onAddressChange && <label>{addressLabel}<input value={search} maxLength={500} autoComplete="street-address" onChange={event => { const text = event.target.value; interacted.current = true; ++version.current; setSearch(text); onAddressChange(text); onInvalidate?.(); if (source.current !== 'manual') setDraft(undefined); setReverseAddress(''); setLookup(true); setOpen(true); }} placeholder="Building, street, area and city" /></label>}
    {onAddressChange && <small>Address search uses Geoapify.</small>}
    {results.length > 0 && <ul className="fg-location-results" aria-label="Suggested addresses">{results.map(result => <li key={`${result.address}-${result.point.lat}-${result.point.lng}`}><button type="button" onClick={() => { const complete = result.address.toLowerCase().includes(search.trim().toLowerCase()) ? result.address : `${search.trim()}, ${result.address}`; onAddressChange?.(complete.slice(0, 500)); setSearch(complete.slice(0, 500)); confirm(result.point); }}>{result.address}</button></li>)}</ul>}
    {!open && value && <p className="fg-location-confirmed"><MapPin size={16} /> Location confirmed <button type="button" onClick={() => { setOpen(true); setDraft(value); }}>Change</button></p>}
    {open && <div className={fullscreen ? 'fg-location-expanded' : undefined}>
      <div className="fg-location-toolbar"><button type="button" onClick={locate} disabled={busy}><LocateFixed size={17} /> {busy ? 'Finding location…' : 'Use my current location'}</button><button type="button" onClick={() => setFullscreen(!fullscreen)}>{fullscreen ? 'Exit fullscreen' : 'Fullscreen map'}</button></div>
      <Suspense fallback={<p role="status">Loading map…</p>}><LocationMap value={draft} onChange={adjusted} /></Suspense>
      {accuracy !== undefined && <p>Estimated GPS accuracy: {Math.round(accuracy)} metres. Adjust the pin if needed.</p>}
      {reverseAddress && <p>Near: {reverseAddress}</p>}
      {draft && <button className="primary-button fg-location-confirm" type="button" onClick={() => confirm(draft, reverseAddress)}>Confirm {role === 'DONOR' ? 'pickup' : 'location'}</button>}
    </div>}
    {message && <p role="status">{message}</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}
