/** Extract a coarse place name only from a recognisable plus-code address. */
export function pickupLocality(address: string | null | undefined): string | null {
  if (!address) return null;
  const parts = address.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length < 5 || !/^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}$/i.test(parts[0]) || !/^india$/i.test(parts.at(-1) ?? '')) return null;
  parts.pop();
  if (/^\d{6}$/.test(parts.at(-1) ?? '')) parts.pop();
  else if (/\b\d{6}$/.test(parts.at(-1) ?? '')) parts[parts.length - 1] = parts[parts.length - 1].replace(/\s*\d{6}$/, '');
  else return null;
  if (parts.length < 3) return null;
  parts.pop();
  const locality = parts.at(-1);
  if (!locality || /\d|\+|\b(?:district|road|street|lane|highway|building|floor|house|apartment|colony)\b/i.test(locality)) return null;
  return locality;
}
