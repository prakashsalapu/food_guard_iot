import type { Point } from '../food/api';
export function navigationLink(lat?: number, lng?: number, origin?: Point, mode: 'driving' | 'two-wheeler' = 'driving') {
  if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('destination', `${lat},${lng}`);
  url.searchParams.set('travelmode', mode);
  url.searchParams.set('dir_action', 'navigate');
  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng) && Math.abs(origin.lat) <= 90 && Math.abs(origin.lng) <= 180) url.searchParams.set('origin', `${origin.lat},${origin.lng}`);
  return url.toString();
}
export function contactLinks(phone?: string | null) {
  if (!phone || !/^\+?[0-9 ()-]+$/.test(phone)) return null;
  const normalized = phone.replace(/[ ()-]/g, '');
  const digits = normalized.replace(/^\+/, '');
  if (digits.length < 7 || digits.length > 15) return null;
  // Existing Indian 10-digit mobile contacts can use India's country code. Other
  // local numbers stay callable but require an explicit country code for WhatsApp.
  const international = normalized.startsWith('+') ? digits : /^[6-9]\d{9}$/.test(digits) ? '91' + digits : /^91[6-9]\d{9}$/.test(digits) ? digits : null;
  return { call: 'tel:' + normalized, whatsapp: international ? 'https://wa.me/' + international : null };
}
