export function contactLinks(phone?: string | null) {
  if (!phone || !/^\+?[0-9 ()-]+$/.test(phone)) return null;
  const normalized = phone.replace(/[ ()-]/g, '');
  const digits = normalized.replace(/^\+/, '');
  if (digits.length < 7 || digits.length > 15) return null;
  const international = normalized.startsWith('+') ? digits : /^[6-9]\d{9}$/.test(digits) ? '91' + digits : /^91[6-9]\d{9}$/.test(digits) ? digits : null;
  return { call: 'tel:' + normalized, whatsapp: international ? 'https://wa.me/' + international : null };
}
