export type DeliveryMarkerKind = 'pickup' | 'dropoff' | 'volunteer';

// SVGs are bundled locally as data URLs; marker artwork never makes a network request.
export function deliveryMarkerIcon(kind: DeliveryMarkerKind, stale = false, heading?: number, navigation = false): google.maps.Icon {
  if (kind === 'volunteer' && navigation && !stale) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#2563eb" stroke="white" stroke-width="3"/><path d="M24 7 36 37 24 31 12 37z" fill="white"/></svg>`;
    return { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, scaledSize: new google.maps.Size(48, 48), anchor: new google.maps.Point(24, 24) };
  }
  const color = kind === 'pickup' ? '#e87524' : kind === 'dropoff' ? '#128047' : stale ? '#8a6b55' : '#126f45';
  const artwork = kind === 'pickup'
    ? `<path d="M13 23h22v14H13zM11 22l3-8h20l3 8M13 23c2 3 5 3 7 0 2 3 5 3 7 0 2 3 5 3 8 0M21 37v-8h6v8" fill="none" stroke="white" stroke-width="2.4" stroke-linejoin="round"/>`
    : kind === 'dropoff'
      ? `<path d="M11 24 24 13l13 11M15 22v15h18V22" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 32c-7-4-4-9 0-6 4-3 7 2 0 6" fill="white"/>`
      : `<g transform="rotate(${Number.isFinite(heading) ? heading! - 90 : 0} 24 24)"><circle cx="15" cy="32" r="4" fill="#172b25" stroke="white" stroke-width="1.5"/><circle cx="33" cy="32" r="4" fill="#172b25" stroke="white" stroke-width="1.5"/><path d="M14 30h9l4-9h5l2 9h-5l-3 3H18z" fill="#fff" stroke="#143f2c" stroke-width="1.5" stroke-linejoin="round"/><path d="M24 20l-2-5h7l3 6M29 15h5M19 20h7v7h-7z" fill="#ffbf60" stroke="#143f2c" stroke-width="1.5" stroke-linejoin="round"/></g>`;
  const text = kind === 'pickup' ? 'Pickup' : kind === 'dropoff' ? 'Drop' : stale ? 'Stale' : 'Live';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="72" viewBox="0 0 64 72"><ellipse cx="32" cy="53" rx="16" ry="4" fill="#172b25" opacity=".2"/><path d="M32 4c-13 0-23 10-23 23 0 13 13 24 23 29 10-5 23-16 23-29C55 14 45 4 32 4z" fill="${color}" stroke="white" stroke-width="3"/><g transform="translate(8 3)">${artwork}</g><rect x="7" y="54" width="50" height="16" rx="8" fill="white" stroke="${color}" stroke-width="1"/><text x="32" y="65" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" font-weight="700" fill="${color}">${text}</text></svg>`;
  return { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, scaledSize: new google.maps.Size(48, 54), anchor: new google.maps.Point(24, 42) };
}
