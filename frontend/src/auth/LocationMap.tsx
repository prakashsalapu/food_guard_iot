import { useEffect, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { applyVectorTiltWhenReady, loadGoogleMaps, onMapsFailure } from '../lib/google-maps';
import type { ServiceLocation } from './LocationSelector';
import { useResolvedTheme } from '../theme/useResolvedTheme';

const rounded = (point: ServiceLocation): ServiceLocation => ({ lat: +point.lat.toFixed(6), lng: +point.lng.toFixed(6) });

export default function LocationMap({ value, onChange, onLocate, onMoving, busy, locateRequest }: { value?: ServiceLocation; onChange: (value: ServiceLocation) => void; onLocate?: () => void; onMoving?: () => void; busy?: boolean; locateRequest?: number }) {
  const theme = useResolvedTheme();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const camera = useRef<{ center: google.maps.LatLngLiteral; zoom?: number; heading?: number; tilt?: number } | null>(null);
  const change = useRef(onChange); change.current = onChange;
  const initial = useRef(value);
  const lastPoint = useRef(value ? rounded(value) : undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const failed = useRef(false);
  const lastLocate = useRef(locateRequest);
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setReady(false);
    const off = onMapsFailure(() => { if (active) { failed.current = true; setError('Google Maps could not authenticate. Check the key, restrictions and quota.'); } });
    void loadGoogleMaps().then(maps => {
      if (!active || !host.current) return;
      const mapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim();
      const saved = camera.current;
      const instance = new maps.Map(host.current, { center: saved?.center ?? initial.current ?? { lat: 15, lng: 30 }, zoom: saved?.zoom ?? (initial.current ? 14 : 2), gestureHandling: 'greedy', cameraControl: false, zoomControl: false, disableDefaultUI: true, clickableIcons: false, mapTypeId: 'roadmap', colorScheme: theme, renderingType: 'VECTOR', heading: saved?.heading ?? 0, ...(saved?.tilt !== undefined ? { tilt: saved.tilt } : {}), headingInteractionEnabled: true, tiltInteractionEnabled: true, ...(mapId ? { mapId } : {}) });
      map.current = instance;
      if (!saved) applyVectorTiltWhenReady(instance);
      instance.addListener('idle', () => {
        clearTimeout(timer.current);
        if (failed.current || (instance.getZoom() ?? 0) < 10) return;
        const center = instance.getCenter();
        if (!center) return;
        const point = { lat: +center.lat().toFixed(6), lng: +center.lng().toFixed(6) };
        if (lastPoint.current?.lat === point.lat && lastPoint.current?.lng === point.lng) return;
        timer.current = setTimeout(() => { lastPoint.current = point; change.current(point); }, 350);
      });
      instance.addListener('dragstart', () => { clearTimeout(timer.current); lastPoint.current = undefined; onMoving?.(); });
      setReady(true); setGeneration(value => value + 1);
    }).catch(() => { if (active) setError('Google Maps could not load. Check your connection and map configuration.'); });
    return () => { active = false; clearTimeout(timer.current); off(); if (map.current) { const center = map.current.getCenter(); if (center) { const point = { lat: center.lat(), lng: center.lng() }; camera.current = { center: point, zoom: map.current.getZoom(), heading: map.current.getHeading?.(), tilt: map.current.getTilt?.() }; lastPoint.current = rounded(point); } google.maps.event.clearInstanceListeners(map.current); } map.current = null; };
  }, [theme]);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || !value) return;
    const normalized = rounded(value);
    const locating = lastLocate.current !== locateRequest;
    lastLocate.current = locateRequest;
    if (!locating && lastPoint.current?.lat === normalized.lat && lastPoint.current?.lng === normalized.lng) return;
    clearTimeout(timer.current);
    lastPoint.current = normalized;
    instance.panTo(value); instance.setZoom(locating ? 18 : Math.max(instance.getZoom() ?? 0, 14));
  }, [ready, generation, value?.lat, value?.lng, locateRequest]);
  return <div className="fg-map-area">
    <div ref={host} className="auth-leaflet-map" role="region" aria-label="Service location map" />
    {ready && !error && <><div className="fg-map-pin" aria-hidden="true"><span>Move map to select location</span><i /></div><div className="fg-map-controls">
      <button type="button" aria-label="Use current location" onClick={onLocate} disabled={busy}><Crosshair size={19} /></button>
    </div></>}
    {!ready && !error && <p className="fg-map-status" role="status">Loading Google Mapsâ€¦</p>}
    {error && <p className="fg-map-status field-error" role="alert">{error}</p>}
  </div>;
}

