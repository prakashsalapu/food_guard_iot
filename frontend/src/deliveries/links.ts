export function navigationLink(lat?: number, lng?: number) {
  if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=driving`;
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
