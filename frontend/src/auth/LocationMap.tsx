import { useEffect, useRef, useState } from 'react';
import { Crosshair, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { applyVectorTiltWhenReady, loadGoogleMaps, onMapsFailure } from '../lib/google-maps';
import type { ServiceLocation } from './LocationSelector';

const rounded = (point: ServiceLocation): ServiceLocation => ({ lat: +point.lat.toFixed(6), lng: +point.lng.toFixed(6) });

export default function LocationMap({ value, onChange, onLocate, onMoving, busy, fullscreen, onFullscreen }: { value?: ServiceLocation; onChange: (value: ServiceLocation) => void; onLocate?: () => void; onMoving?: () => void; busy?: boolean; fullscreen?: boolean; onFullscreen?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const change = useRef(onChange); change.current = onChange;
  const initial = useRef(value);
  const lastPoint = useRef(value ? rounded(value) : undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const failed = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const off = onMapsFailure(() => { if (active) { failed.current = true; setError('Google Maps could not authenticate. Check the key, restrictions and quota.'); } });
    void loadGoogleMaps().then(maps => {
      if (!active || !host.current) return;
      const mapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim();
      const instance = new maps.Map(host.current, { center: initial.current ?? { lat: 15, lng: 30 }, zoom: initial.current ? 14 : 2, gestureHandling: 'greedy', cameraControl: true, zoomControl: false, disableDefaultUI: true, clickableIcons: false, mapTypeId: 'roadmap', colorScheme: 'LIGHT', renderingType: 'VECTOR', heading: 0, headingInteractionEnabled: true, tiltInteractionEnabled: true, ...(mapId ? { mapId } : {}) });
      map.current = instance;
      applyVectorTiltWhenReady(instance);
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
      setReady(true);
    }).catch(() => { if (active) setError('Google Maps could not load. Check your connection and map configuration.'); });
    return () => { active = false; clearTimeout(timer.current); off(); if (map.current) google.maps.event.clearInstanceListeners(map.current); map.current = null; };
  }, []);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || !value) return;
    const normalized = rounded(value);
    if (lastPoint.current?.lat === normalized.lat && lastPoint.current?.lng === normalized.lng) return;
    clearTimeout(timer.current);
    lastPoint.current = normalized;
    instance.panTo(value); instance.setZoom(Math.max(instance.getZoom() ?? 0, 14));
  }, [ready, value?.lat, value?.lng]);
  return <div className="fg-map-area">
    <div ref={host} className="auth-leaflet-map" role="region" aria-label="Service location map" />
    {ready && !error && <><div className="fg-map-pin" aria-hidden="true"><span>Move map to select location</span><i /></div><div className="fg-map-controls">
      <button type="button" aria-label="Use current location" onClick={onLocate} disabled={busy}><Crosshair size={19} /></button>
      <div className="fg-map-zoom"><button type="button" aria-label="Zoom in" onClick={() => map.current?.setZoom((map.current.getZoom() ?? 2) + 1)}><Plus size={19} /></button><button type="button" aria-label="Zoom out" onClick={() => map.current?.setZoom((map.current.getZoom() ?? 2) - 1)}><Minus size={19} /></button></div>
      <button type="button" aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen map'} onClick={onFullscreen}>{fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}</button>
    </div></>}
    {!ready && !error && <p className="fg-map-status" role="status">Loading Google Mapsâ€¦</p>}
    {error && <p className="fg-map-status field-error" role="alert">{error}</p>}
  </div>;
}

