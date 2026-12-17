import { useEffect, useRef, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { ServiceLocation } from './LocationSelector';

export default function LocationMap({
  value,
  onChange,
}: {
  value?: ServiceLocation;
  onChange: (value: ServiceLocation) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const change = useRef(onChange);
  const initialPoint = useRef(value);
  const failed = useRef(false);
  const [tileError, setTileError] = useState(false);
  const [canChoose, setCanChoose] = useState(!!value);
  useEffect(() => {
    change.current = onChange;
  }, [onChange]);
  useEffect(() => {
    if (!host.current) return;
    const point = initialPoint.current;
    // Viewport only. No default point is ever written into the form.
    const map = L.map(host.current, {
      scrollWheelZoom: false,
      zoomAnimation: !window.matchMedia('(prefers-reduced-motion: reduce)')
        .matches,
      fadeAnimation: !window.matchMedia('(prefers-reduced-motion: reduce)')
        .matches,
    }).setView(point ? [point.lat, point.lng] : [15, 30], point ? 14 : 2);
    instance.current = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    })
      .on('tileerror', () => {
        failed.current = true;
        setTileError(true);
      })
      .addTo(map);
    const choose = (point: L.LatLng) => {
      if (failed.current || map.getZoom() < 10) return;
      const wrapped = point.wrap();
      if (Math.abs(wrapped.lat) > 90) return;
      change.current({
        lat: +wrapped.lat.toFixed(6),
        lng: +wrapped.lng.toFixed(6),
      });
    };
    map.on('zoomend', () => setCanChoose(map.getZoom() >= 10));
    map.on('click', (event: L.LeafletMouseEvent) => {
      if (map.getZoom() < 10)
        map.setView(event.latlng, Math.min(map.getZoom() + 3, 10));
      else choose(event.latlng);
    });
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && event.target === host.current) {
        event.preventDefault();
        choose(map.getCenter());
      }
    };
    const element = host.current;
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => map.invalidateSize());
    observer?.observe(element);
    element.addEventListener('keydown', keyboard);
    return () => {
      observer?.disconnect();
      element.removeEventListener('keydown', keyboard);
      map.remove();
      instance.current = null;
      marker.current = null;
      failed.current = false;
    };
  }, []);
  useEffect(() => {
    const map = instance.current;
    marker.current?.remove();
    marker.current = null;
    if (!map || !value) return;
    marker.current = L.marker([value.lat, value.lng], {
      draggable: true,
      icon: L.divIcon({ className: 'auth-location-marker', html: '<span></span>', iconSize: [24, 24] }),
    }).on('dragend', (event: L.LeafletEvent) => {
      const point = (event.target as L.Marker).getLatLng().wrap();
      change.current({ lat: +point.lat.toFixed(6), lng: +point.lng.toFixed(6) });
    }).addTo(map);
    map.setView([value.lat, value.lng], Math.max(map.getZoom(), 14));
  }, [value]);
  return (
    <div className="auth-location-map-content">
      <p id="auth-map-instructions">
        Zoom to your neighborhood, then select a pin. With a keyboard, focus the
        map, use arrows to pan, +/− to zoom and Enter to choose the center.
      </p>
      <div
        ref={host}
        className="auth-leaflet-map"
        role="region"
        aria-label="Service location map"
        aria-describedby="auth-map-instructions"
        tabIndex={0}
      />
      <button
        type="button"
        className="auth-map-center"
        disabled={!canChoose || tileError}
        onClick={() => {
          const map = instance.current;
          if (!map || failed.current || map.getZoom() < 10) return;
          const point = map.getCenter().wrap();
          if (Math.abs(point.lat) <= 90)
            onChange({
              lat: +point.lat.toFixed(6),
              lng: +point.lng.toFixed(6),
            });
        }}
      >
        Use map center
      </button>
      {value && <button type="button" className="auth-map-center" onClick={() => instance.current?.setView([value.lat, value.lng], 14)}><LocateFixed size={16} /> Recenter</button>}
      {!canChoose && !tileError && (
        <p className="auth-map-helper">
          Zoom in to neighborhood level to choose an accurate service point.
        </p>
      )}
      {tileError && (
        <p role="alert" className="field-error">
          Map tiles could not load. Check your connection, then close and reopen
          the map. No default location will be used.
        </p>
      )}
    </div>
  );
}
