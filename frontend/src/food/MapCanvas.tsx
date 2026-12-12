import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Point } from './api';

export type MapProps = {
  point?: Point;
  onPick?: (point: Point) => void;
  radius?: number;
  distances?: number[];
};
export default function Canvas({ point, onPick, radius, distances }: MapProps) {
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
  const rings = [...new Set(distances)].sort((a, b) => a - b).join(',');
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
        aria-label={onPick ? 'Pickup location map' : 'Search area map'}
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
