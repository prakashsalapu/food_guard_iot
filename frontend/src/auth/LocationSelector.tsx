import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, MapPin } from 'lucide-react';
import { z } from 'zod';
import { apiError, authTransport } from './api';
import { pointSchema, type Role } from './contracts';
import './location-picker.css';
import { PlacesSearch } from './PlacesSearch';

export type ServiceLocation = z.infer<typeof pointSchema>;
export type ResolvedLocation = { address: string; point: ServiceLocation };
type Selection = { address: string; point?: ServiceLocation; resolved: boolean };
const LocationMap = lazy(() => import('./LocationMap'));
export function LocationSelector({ value, onChange, onInvalidate, error, address = '', onAddressChange, addressLabel = 'Address' }: {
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
  const [message, setMessage] = useState('');
  const [accuracy, setAccuracy] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [open, setOpen] = useState(!value || !address.trim());
  const [fullscreen, setFullscreen] = useState(false);
  const version = useRef(0);
  const interacted = useRef(false);
  useEffect(() => () => { version.current++; }, []);
  useEffect(() => {
    if (interacted.current && open) return;
    setSelection({ address, point: value, resolved: !!value && !!address.trim() });
    if (value && address.trim()) setOpen(false);
    else if (value && !address.trim()) { setOpen(true); onInvalidate?.(); }
  }, [value?.lat, value?.lng, address, open]);
  function selectPlace(prediction: google.maps.places.PlacePrediction) {
    interacted.current = true;
    const request = ++version.current;
    onInvalidate?.(); setResolving(true); setBusy(false);
    setSelection(previous => ({ ...previous, point: undefined, resolved: false }));
    setMessage('Finding the selected address...');
    void (async () => {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ['formattedAddress', 'location'] });
      if (request !== version.current) return;
      const point = pointSchema.parse({ lat: place.location?.lat(), lng: place.location?.lng() });
      const found = z.string().trim().min(1).max(500).parse(place.formattedAddress);
      setSelection({ address: found, point, resolved: true }); onAddressChange?.(found);
      setAccuracy(undefined); setOpen(true); setMessage('Check the address and pin before confirming. In villages the address may describe a nearby area.');
    })().catch(() => { if (request === version.current) setMessage('The selected place has no usable address or location, or Google search is unavailable. Try a nearby village or landmark, or choose a point on the map.'); })
      .finally(() => { if (request === version.current) setResolving(false); });
  }
  function adjusted(point: ServiceLocation) {
    interacted.current = true;
    const request = ++version.current;
    onInvalidate?.();
    setSelection(previous => ({ address: previous.address, point, resolved: false }));
    setAccuracy(undefined); setResolving(true); setBusy(false);
    setMessage('Finding the address for the selected location…');
    void authTransport.post('/location/reverse', point).then(response => {
      if (request !== version.current) return;
      const found = z.object({ address: z.string().trim().min(1).max(500) }).parse(response.data.data).address;
      setSelection({ address: found, point, resolved: true });
      onAddressChange?.(found);
      setMessage('Check the address and pin before confirming. In villages the address may describe a nearby area.');
    }).catch(error => {
      if (request === version.current) setMessage(apiError(error).code === 'RATE_LIMITED' ? 'Address lookup quota reached. Please try again later.' : 'Could not resolve an address for this location. Try a nearby point or search for a village or landmark.');
    }).finally(() => { if (request === version.current) setResolving(false); });
  }
  function locate() {
    if (!window.isSecureContext) { setMessage('Location requires HTTPS or localhost.'); return; }
    if (!navigator.geolocation) { setMessage('This browser does not support location access.'); return; }
    interacted.current = true;
    const request = ++version.current;
    onInvalidate?.(); setSelection(previous => ({ ...previous, point: undefined, resolved: false }));
    setResolving(false); setBusy(true); setOpen(true); setMessage('Finding your current location…');
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== version.current) return;
      setBusy(false);
      const { latitude, longitude, accuracy: metres } = position.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) { setMessage('The device returned an invalid location.'); return; }
      adjusted({ lat: latitude, lng: longitude });
      setAccuracy(Number.isFinite(metres) && metres >= 0 ? metres : undefined);
    }, failure => { if (request !== version.current) return; setBusy(false); setMessage(failure.code === 1 ? 'Location permission was denied. Allow location access in your browser settings and try again.' : failure.code === 3 ? 'Location request timed out.' : 'Location is unavailable.'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  const confirm = () => {
    if (!selection.point || !selection.resolved || resolving || busy || !selection.address.trim()) return;
    ++version.current;
    onChange({ address: selection.address, point: selection.point });
    setOpen(false); setFullscreen(false); setMessage('');
  };
  return <div className="fg-location-picker">
    {onAddressChange && <label>{addressLabel}<input value={selection.address} readOnly aria-readonly="true" placeholder="Select a location on the map" /></label>}
    {!open && <p className="fg-location-confirmed"><MapPin size={16} /> {selection.resolved ? 'Location confirmed' : 'Choose a location'} <button type="button" onClick={() => { interacted.current = true; setOpen(true); }}>Change</button></p>}
    {open && <div className={`fg-location-card${fullscreen ? ' fg-location-expanded' : ''}`}>
      <div className="fg-location-map-wrap">
        <div className="fg-location-search-row"><button type="button" className="fg-location-back" aria-label="Back" onClick={() => { setOpen(false); setFullscreen(false); }}><ArrowLeft size={20} /></button><PlacesSearch onSelect={selectPlace} /></div>
        <Suspense fallback={<p role="status">Loading map?</p>}><LocationMap value={selection.point} onChange={adjusted} onLocate={locate} onMoving={() => { ++version.current; onInvalidate?.(); setSelection(previous => ({ ...previous, resolved: false })); setResolving(true); setMessage('Move the map to select a location.'); }} busy={busy} fullscreen={fullscreen} onFullscreen={() => setFullscreen(previous => !previous)} /></Suspense>
      </div>
      <div className="fg-address-panel">
        <div className="fg-address-heading"><MapPin size={20} /><div><span>SELECTED LOCATION</span><strong>{selection.resolved ? selection.address.split(',')[0] : 'Choose your location'}</strong></div></div>
        <p className="fg-address-detail">{resolving || busy ? 'Finding your address?' : selection.resolved ? selection.address : 'Search for an address or move the map to select a location.'}</p>
        {accuracy !== undefined && <p className="fg-address-detail">GPS accuracy: about {Math.round(accuracy)} metres.</p>}
        {message && <p className="fg-location-message" role="status">{message}</p>}
        <button className="primary-button fg-location-confirm" type="button" disabled={!selection.point || !selection.resolved || resolving || busy} onClick={confirm}>Confirm location</button>
      </div>
    </div>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}
