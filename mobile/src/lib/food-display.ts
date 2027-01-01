/** Format decimal quantities without rounding the stored value. */
export function foodQuantity(quantity: string | number) {
  const value = String(quantity);
  return /^-?\d+\.\d+$/.test(value) ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

export function foodAmount(quantity: string | number, unit: string) {
  const value = foodQuantity(quantity);
  return unit === 'KG' ? `${value} kg` : `${value} ${Number(value) === 1 ? 'serving' : 'servings'}`;
}

export function foodDate(value: string | Date) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Unavailable';
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\u202f/g, ' ').replace(/\b(?:am|pm)\b/gi, part => part.toUpperCase());
  return `${day} \u00b7 ${time}`;
}

/** Extract a locality only from a recognisable Indian formatted address. */
export function pickupLocality(address?: string | null) {
  if (!address) return undefined;
  const parts = address.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length < 4 || !/^india$/i.test(parts.at(-1) ?? '')) return undefined;
  parts.pop();
  if (/^\d{6}$/.test(parts.at(-1) ?? '')) parts.pop();
  else if (/\b\d{6}$/.test(parts.at(-1) ?? '')) parts[parts.length - 1] = parts[parts.length - 1].replace(/\s*\d{6}$/, '');
  else return undefined;
  if (parts.length < 2) return undefined;
  parts.pop(); // State.
  const locality = parts.at(-1);
  if (!locality || /\d|\+|\b(?:district|road|street|lane|highway|building|floor)\b/i.test(locality)) return undefined;
  return locality;
}

