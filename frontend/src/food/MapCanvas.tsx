import { useEffect, useRef, useState } from 'react';
import { applyVectorTiltWhenReady, loadGoogleMaps, onMapsFailure } from '../lib/google-maps';
import type { Point } from './api';
import { deliveryMarkerIcon, type DeliveryMarkerKind } from './delivery-markers';
import { useResolvedTheme } from '../theme/useResolvedTheme';
export type MapProps = { routeLines?: Point[][]; point?: Point; onPick?: (point: Point) => void; radius?: number; distances?: number[]; markers?: { point: Point; label: string; color: string; kind?: DeliveryMarkerKind; stale?: boolean; heading?: number; speed?: number }[]; viewportKey?: string; recenterRequest?: number; recenterPoint?: Point; follow?: boolean };
export default function Canvas({ point, onPick, radius, distances, markers, routeLines, viewportKey, recenterRequest, recenterPoint, follow = false }: MapProps) {
  const theme = useResolvedTheme();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const camera = useRef<{ center: google.maps.LatLngLiteral; zoom?: number; heading?: number; tilt?: number } | null>(null);
  const restoredCamera = useRef(false);
  const deliveryMarkers = useRef(new Map<string, google.maps.Marker | google.maps.marker.AdvancedMarkerElement>());
  const markerLibrary = useRef<google.maps.MarkerLibrary | null>(null);
  const displayedPositions = useRef(new Map<string, Point>());
  const targets = useRef(new Map<string, Point>());
  const movement = useRef(new Map<string, number>());
  const cameraFrame = useRef<number | undefined>(undefined);
  const wasFollowing = useRef(false);
  const pick = useRef(onPick); pick.current = onPick;
  const failed = useRef(false);
  const viewport = useRef({ key: viewportKey, request: recenterRequest, fitted: false, hadRoute: false, interacted: false, focused: false });
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setReady(false);
    const node = host.current;
    const markInteraction = () => { viewport.current.interacted = true; if (cameraFrame.current !== undefined) cancelAnimationFrame(cameraFrame.current); };
    const off = onMapsFailure(() => { if (active) { failed.current = true; setError('Google Maps could not authenticate. Check the key, restrictions and quota.'); } });
    void loadGoogleMaps().then(async maps => {
      const deliveryMap = markers !== undefined;
      const mapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim();
      if (deliveryMap && mapId) {
        try { markerLibrary.current = await maps.importLibrary('marker') as google.maps.MarkerLibrary; }
        catch { markerLibrary.current = null; }
      }
      if (!active || !host.current) return;
      const saved = camera.current;
      const instance = new maps.Map(host.current, { center: saved?.center ?? { lat: 15, lng: 30 }, zoom: saved?.zoom ?? 2, gestureHandling: 'greedy', ...(deliveryMap ? { disableDefaultUI: true, fullscreenControl: false } : {}), cameraControl: false, zoomControl: false, mapTypeControl: false, streetViewControl: false, mapTypeId: 'roadmap', colorScheme: theme, renderingType: 'VECTOR', heading: saved?.heading ?? 0, ...(saved?.tilt !== undefined ? { tilt: saved.tilt } : {}), headingInteractionEnabled: true, tiltInteractionEnabled: true, ...(mapId ? { mapId } : {}) });
      map.current = instance;
      restoredCamera.current = !!saved;
      if (!saved) applyVectorTiltWhenReady(instance);
      host.current.addEventListener('pointerdown', markInteraction);
      host.current.addEventListener('wheel', markInteraction, { passive: true });
      host.current.addEventListener('keydown', markInteraction);
      instance.addListener('dragstart', markInteraction);
      instance.addListener('click', (event: google.maps.MapMouseEvent) => { if (!failed.current && event.latLng) pick.current?.({ lat: +event.latLng.lat().toFixed(6), lng: +event.latLng.lng().toFixed(6) }); });
      setReady(true); setGeneration(value => value + 1);
    }).catch(() => { if (active) setError('Google Maps could not load. Coordinates and list results remain available.'); });
    return () => { active = false; off(); node?.removeEventListener('pointerdown', markInteraction); node?.removeEventListener('wheel', markInteraction); node?.removeEventListener('keydown', markInteraction); movement.current.forEach(cancelAnimationFrame); movement.current.clear(); targets.current.clear(); displayedPositions.current.clear(); deliveryMarkers.current.forEach(marker => { if ('setMap' in marker) marker.setMap(null); else marker.map = null; }); deliveryMarkers.current.clear(); if (map.current) { const center = map.current.getCenter?.(); if (center) camera.current = { center: { lat: center.lat(), lng: center.lng() }, zoom: map.current.getZoom(), heading: map.current.getHeading?.(), tilt: map.current.getTilt?.() }; google.maps.event.clearInstanceListeners(map.current); } map.current = null; };
  }, [theme]);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const used = new Set<string>();
    (markers ?? []).forEach((item, index) => {
      const key = item.kind ?? `marker:${index}`;
      used.add(key);
      const icon = item.kind ? deliveryMarkerIcon(item.kind, item.stale, item.heading, follow) : { path: google.maps.SymbolPath.CIRCLE, fillColor: item.color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2, scale: 8 };
      const existing = deliveryMarkers.current.get(key);
      if (existing) {
        const target = targets.current.get(key);
        const changed = !target || target.lat !== item.point.lat || target.lng !== item.point.lng;
        const previous = displayedPositions.current.get(key);
        const setPosition = (position: Point) => { displayedPositions.current.set(key, position); if ('setPosition' in existing) existing.setPosition(position); else existing.position = position; };
        const frame = movement.current.get(key);
        if ((changed || item.stale) && frame !== undefined) cancelAnimationFrame(frame);
        if (changed || item.stale) movement.current.delete(key);
        if (changed && item.kind === 'volunteer' && !item.stale && previous && (previous.lat !== item.point.lat || previous.lng !== item.point.lng)) {
          const start = performance.now();
          const from = previous;
          const longitudeDelta = ((item.point.lng - from.lng + 540) % 360) - 180;
          const animate = (time: number) => {
            const progress = Math.min(1, (time - start) / 500);
            const eased = progress * (2 - progress);
            setPosition({ lat: from.lat + (item.point.lat - from.lat) * eased, lng: ((from.lng + longitudeDelta * eased + 540) % 360) - 180 });
            if (progress < 1) movement.current.set(key, requestAnimationFrame(animate));
            else movement.current.delete(key);
          };
          movement.current.set(key, requestAnimationFrame(animate));
        } else if (changed || item.stale) setPosition(item.point);
        if ('setTitle' in existing) { existing.setTitle(item.label); existing.setIcon(icon); }
        else {
          existing.title = item.label;
          const image = existing.firstElementChild;
          if (image instanceof HTMLImageElement && 'url' in icon && image.src !== icon.url) image.src = icon.url;
        }
      }
      else if (markerLibrary.current && item.kind && 'url' in icon) {
        const image = document.createElement('img');
        image.src = icon.url; image.width = 48; image.height = 54; image.alt = '';
        const marker = new markerLibrary.current.AdvancedMarkerElement({ map: instance, position: item.point, title: item.label, anchorLeft: '-50%', anchorTop: '-77.78%' });
        marker.append(image);
        deliveryMarkers.current.set(key, marker);
        displayedPositions.current.set(key, item.point);
      } else {
        deliveryMarkers.current.set(key, new google.maps.Marker({ map: instance, position: item.point, title: item.label, icon }));
        displayedPositions.current.set(key, item.point);
      }
      targets.current.set(key, item.point);
    });
    deliveryMarkers.current.forEach((marker, key) => { if (!used.has(key)) { const frame = movement.current.get(key); if (frame !== undefined) cancelAnimationFrame(frame); movement.current.delete(key); targets.current.delete(key); displayedPositions.current.delete(key); if ('setMap' in marker) marker.setMap(null); else marker.map = null; deliveryMarkers.current.delete(key); } });
  }, [ready, generation, markers, follow]);
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const lines = (routeLines ?? []).filter(line => line.length > 0).map(line => new google.maps.Polyline({ map: instance, path: line, strokeColor: theme === 'DARK' ? '#70b5ff' : '#2563eb', strokeWeight: 4 }));
    return () => { lines.forEach(line => line.setMap(null)); };
  }, [ready, generation, routeLines, theme]);
  const rings = [...new Set(distances)].filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b).join(',');
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const overlays: (google.maps.Marker | google.maps.Circle)[] = [];
    const bounds = new google.maps.LatLngBounds();
    for (const line of routeLines ?? []) {
      line.forEach(p => bounds.extend(p));
    }
    for (const item of markers ?? []) {
      bounds.extend(item.point);
    }
    if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng) && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) {
      bounds.extend(point);
      overlays.push(new google.maps.Marker({ map: instance, position: point, title: 'Search location' }));
      for (const distance of [radius, ...rings.split(',').map(Number)]) {
        if (!distance || !Number.isFinite(distance) || distance <= 0) continue;
        const circle = new google.maps.Circle({ map: instance, center: point, radius: distance, strokeColor: '#047857', strokeWeight: 1, fillColor: '#047857', fillOpacity: 0.05 });
        overlays.push(circle); const circleBounds = circle.getBounds(); if (circleBounds) bounds.union(circleBounds);
      }
    }
    const state = viewport.current;
    if (viewportKey !== undefined && state.key !== viewportKey) {
      state.key = viewportKey; state.fitted = false; state.hadRoute = false;
    }
    const hasRoute = !!routeLines?.some(line => line.length > 0);
    const shouldFit = !restoredCamera.current && !follow && !state.focused && state.request === recenterRequest && (viewportKey === undefined || !state.fitted || (hasRoute && !state.hadRoute && !state.interacted));
    restoredCamera.current = false;
    let fitListener: google.maps.MapsEventListener | undefined;
    if (!bounds.isEmpty() && shouldFit) {
      state.fitted = true;
      if ((markers?.length ?? 0) + (point ? 1 : 0) === 1 && !radius && !rings && !routeLines?.length) { instance.setCenter(bounds.getCenter()); instance.setZoom(14); }
      else { instance.fitBounds(bounds, markers ? { top: 64, right: 88, bottom: 72, left: 48 } : 24); fitListener = google.maps.event.addListenerOnce(instance, 'idle', () => { if ((viewportKey === undefined || !state.interacted) && (instance.getZoom() ?? 0) > 15) instance.setZoom(15); }); }
    }
    if (hasRoute) state.hadRoute = true;
    return () => { fitListener?.remove(); overlays.forEach(overlay => overlay.setMap(null)); };
  }, [ready, generation, point?.lat, point?.lng, radius, rings, markers, routeLines, viewportKey, recenterRequest, follow]);
  const rider = markers?.find(item => item.kind === 'volunteer');
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const state = viewport.current;
    if (follow && !wasFollowing.current) { state.interacted = false; state.focused = false; }
    wasFollowing.current = follow;
    const requested = state.request !== recenterRequest;
    if (requested) {
      state.request = recenterRequest;
      const target = recenterPoint ?? rider?.point;
      if (!target) return;
      state.focused = true; state.interacted = false;
      if (!follow) { instance.panTo(target); instance.setZoom(18); return; }
    }
    if (!follow || !rider || rider.stale || state.interacted) return;
    const target = requested && recenterPoint ? recenterPoint : rider.point;
    if (instance.getRenderingType?.() !== 'VECTOR' || typeof instance.moveCamera !== 'function') {
      instance.panTo(target);
      if (!state.focused || requested) instance.setZoom(18);
      state.focused = true;
      return;
    }
    const heading = rider.heading ?? instance.getHeading() ?? 0;
    const radians = heading * Math.PI / 180;
    const ahead = { lat: target.lat + 35 * Math.cos(radians) / 111320, lng: target.lng + 35 * Math.sin(radians) / (111320 * Math.max(0.01, Math.cos(target.lat * Math.PI / 180))) };
    const center = instance.getCenter();
    const start = center ? { lat: center.lat(), lng: center.lng() } : ahead;
    const initialHeading = instance.getHeading() ?? heading;
    const initialZoom = instance.getZoom() ?? 18;
    const desiredZoom = 19 - Math.min(1, Math.max(0, (rider.speed ?? 0) / 15));
    const targetZoom = state.focused ? initialZoom + Math.max(-0.35, Math.min(0.35, desiredZoom - initialZoom)) : desiredZoom;
    const initialTilt = instance.getTilt() ?? 0;
    const headingDelta = ((heading - initialHeading + 540) % 360) - 180;
    if (cameraFrame.current !== undefined) cancelAnimationFrame(cameraFrame.current);
    const started = performance.now();
    const animate = (time: number) => {
      if (state.interacted) return;
      const progress = Math.min(1, Math.max(0, (time - started) / 500));
      const eased = progress * (2 - progress);
      instance.moveCamera({ center: { lat: start.lat + (ahead.lat - start.lat) * eased, lng: start.lng + (ahead.lng - start.lng) * eased }, heading: (initialHeading + headingDelta * eased + 360) % 360, zoom: initialZoom + (targetZoom - initialZoom) * eased, tilt: initialTilt + (50 - initialTilt) * eased });
      if (progress < 1) cameraFrame.current = requestAnimationFrame(animate);
      else { cameraFrame.current = undefined; state.focused = true; }
    };
    cameraFrame.current = requestAnimationFrame(animate);
    return () => { if (cameraFrame.current !== undefined) cancelAnimationFrame(cameraFrame.current); };
  }, [ready, generation, follow, rider?.point.lat, rider?.point.lng, rider?.stale, rider?.heading, rider?.speed, recenterRequest, recenterPoint?.lat, recenterPoint?.lng]);
  return <><div className="food-map" ref={host} role="region" aria-label={markers ? 'Delivery locations map' : onPick ? 'Pickup location map' : 'Search area map'} />{!ready && !error && <p role="status">Loading Google Maps…</p>}{error && <p role="status">{error}</p>}</>;
}
