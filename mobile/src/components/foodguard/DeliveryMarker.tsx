import { useEffect, useRef, useState } from 'react';
import { Marker, type LatLng } from 'react-native-maps';
import { SvgXml } from 'react-native-svg';

type Kind = 'pickup' | 'dropoff' | 'volunteer';
export function DeliveryMarker({ kind, coordinate, stale = false, heading, title }: { kind: Kind; coordinate: LatLng; stale?: boolean; heading?: number; title: string }) {
  const [displayed, setDisplayed] = useState(coordinate);
  const current = useRef(coordinate);
  const { latitude, longitude } = coordinate;
  useEffect(() => {
    const target = { latitude, longitude };
    if (kind !== 'volunteer' || stale) { current.current = target; return; }
    // Android's imperative animator can dereference a removed/uninitialized native marker.
    // Animate the controlled coordinate instead, cancelling when this marker unmounts.
    const origin = current.current, started = Date.now();
    const timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - started) / 500);
      current.current = { latitude: origin.latitude + (latitude - origin.latitude) * progress, longitude: origin.longitude + (longitude - origin.longitude) * progress };
      setDisplayed(current.current);
      if (progress === 1) clearInterval(timer);
    }, 32);
    return () => clearInterval(timer);
  }, [latitude, longitude, kind, stale]);
  const color = kind === 'pickup' ? '#e87524' : kind === 'dropoff' ? '#128047' : stale ? '#8a6b55' : '#126f45';
  const artwork = kind === 'pickup' ? '<path d="M13 23h22v14H13zM11 22l3-8h20l3 8M13 23c2 3 5 3 7 0 2 3 5 3 7 0 2 3 5 3 8 0M21 37v-8h6v8" fill="none" stroke="white" stroke-width="2.4" stroke-linejoin="round"/>' : kind === 'dropoff' ? '<path d="M11 24 24 13l13 11M15 22v15h18V22" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 32c-7-4-4-9 0-6 4-3 7 2 0 6" fill="white"/>' : `<g transform="rotate(${Number.isFinite(heading) ? heading! : 0} 24 24)"><path d="M24 7 L35 36 L24 30 L13 36 Z" fill="white" stroke="#143f2c" stroke-width="2" stroke-linejoin="round"/></g>`;
  const label = kind === 'pickup' ? 'Pickup' : kind === 'dropoff' ? 'Drop' : stale ? 'Stale' : 'Live';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="72" viewBox="0 0 64 72"><ellipse cx="32" cy="53" rx="16" ry="4" fill="#172b25" opacity=".2"/><path d="M32 4c-13 0-23 10-23 23 0 13 13 24 23 29 10-5 23-16 23-29C55 14 45 4 32 4z" fill="${color}" stroke="white" stroke-width="3"/><g transform="translate(8 3)">${artwork}</g><rect x="7" y="54" width="50" height="16" rx="8" fill="white" stroke="${color}" stroke-width="1"/><text x="32" y="65" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" font-weight="700" fill="${color}">${label}</text></svg>`;
  const arrow = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="${stale ? '#8a6b55' : '#58C5A3'}" stroke="white" stroke-width="3"/>${artwork}</svg>`;
  return <Marker coordinate={kind === 'volunteer' && !stale ? displayed : coordinate} title={title} anchor={kind === 'volunteer' ? { x: 0.5, y: 0.5 } : { x: 0.5, y: 0.778 }}><SvgXml xml={kind === 'volunteer' ? arrow : svg} width={kind === 'volunteer' ? 40 : 48} height={kind === 'volunteer' ? 40 : 54} /></Marker>;
}
