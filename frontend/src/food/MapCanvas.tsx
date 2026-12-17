import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Point } from './api';

export type MapProps = {
  routeLines?: Point[][];
  point?: Point;
  onPick?: (point: Point) => void;
  radius?: number;
  distances?: number[];
  markers?: { point: Point; label: string; color: string }[];
};
export default function Canvas({
  point,
  onPick,
  radius,
  distances,
  markers,
  routeLines,
}: MapProps) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const pick = useRef(onPick);
  const [tileError, setTileError] = useState(false);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);
  useEffect(() => {
    if (!host.current) return;
    const instance = L.map(host.current, { scrollWheelZoom: false }).setView(
      [15, 30],
      2,
    );
    map.current = instance;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    })
      .on('tileerror', () => setTileError(true))
      .addTo(instance);
    instance.on('click', (e: L.LeafletMouseEvent) =>
      pick.current?.({
        lat: +e.latlng.lat.toFixed(6),
        lng: +e.latlng.wrap().lng.toFixed(6),
      }),
    );
    return () => {
      instance.remove();
      map.current = null;
    };
  }, []);
  const lat = point?.lat,
    lng = point?.lng;
  useEffect(() => {
    if (!map.current || !routeLines?.length) return;
    const layer = L.layerGroup().addTo(map.current);
    for (const line of routeLines) L.polyline(line.map(point => [point.lat, point.lng] as L.LatLngTuple), { color: '#15803d', weight: 4 }).addTo(layer);
    return () => { layer.remove(); };
  }, [routeLines]);
  const rings = [...new Set(distances)].sort((a, b) => a - b).join(',');
  useEffect(() => {
    const instance = map.current;
    if (!instance || !markers?.length) return;
    const layers = L.layerGroup().addTo(instance);
    const bounds = L.latLngBounds([]);
    for (const { point, label, color } of markers) {
      const center = L.latLng(point.lat, point.lng);
      bounds.extend(center);
      const tooltip = document.createElement('span');
      tooltip.textContent = label;
      L.circleMarker(center, {
        radius: 8,
        color: '#fff',
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      })
        .bindTooltip(tooltip)
        .addTo(layers);
    }
    instance.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    return () => {
      layers.remove();
    };
  }, [markers]);
  useEffect(() => {
    const instance = map.current;
    if (
      !instance ||
      lat === undefined ||
      lng === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    )
      return;
    const center: L.LatLngTuple = [lat, lng];
    const layers = L.layerGroup().addTo(instance);
    L.circleMarker(center, {
      radius: 7,
      color: '#fff',
      weight: 2,
      fillColor: '#047857',
      fillOpacity: 1,
    }).addTo(layers);
    const searchRadius =
      Number.isFinite(radius) && Number(radius) > 0 ? radius : undefined;
    if (searchRadius)
      L.circle(center, {
        radius: searchRadius,
        color: '#047857',
        weight: 2,
        fillOpacity: 0.05,
      }).addTo(layers);
    for (const distance of rings.split(',').map(Number).filter(Boolean)) {
      L.circle(center, {
        radius: distance,
        color: '#2563a1',
        weight: 1,
        dashArray: '5 5',
        fill: false,
      }).addTo(layers);
    }
    const extent = Math.max(searchRadius ?? 0, ...rings.split(',').map(Number));
    if (extent)
      instance.fitBounds(L.latLng(center).toBounds(extent * 2), {
        padding: [8, 8],
        maxZoom: 15,
      });
    else instance.setView(center, 14);
    return () => {
      layers.remove();
    };
  }, [lat, lng, radius, rings]);
  return (
    <>
      <div
        className="food-map"
        ref={host}
        role="region"
        aria-label={
          markers
            ? 'Delivery locations map'
            : onPick
              ? 'Pickup location map'
              : 'Search area map'
        }
      />
      {tileError && (
        <p role="status">
          Map tiles are unavailable. Coordinates and list results remain
          available.
        </p>
      )}
    </>
  );
}
