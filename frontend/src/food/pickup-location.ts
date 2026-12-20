type Locality = { village?: string | null; locality?: string | null; suburb?: string | null; town?: string | null; city?: string | null };

const nonLocality = /\b(?:park|bakery|sweets|shop|store|restaurant|hotel|school|college|hospital|block|temple|office|building|canal|road|rd|street|st|lane|ln|highway|hwy|avenue|ave|near|market)\b/i;
const region = /^(?:india|bharat|united states|united kingdom|ap|andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi)$/i;

function candidate(value: string): string | undefined {
  const cleaned = value.replace(/\s*[-–]\s*\d{5,6}\b.*$/, '').trim();
  return cleaned && !nonLocality.test(cleaned) && !region.test(cleaned) && /^[\p{L}\p{M} .'-]+$/u.test(cleaned) ? cleaned : undefined;
}

export function formatPickupLocation(address?: string | null, locality?: Locality): string {
  for (const value of [locality?.village, locality?.locality, locality?.suburb, locality?.town, locality?.city]) {
    if (value?.trim()) return value.trim();
  }
  if (!address?.trim()) return 'Location not provided';
  if (!address.includes(',')) return address;
  const labelled = address.match(/(?:^|,)\s*(?:village|locality|suburb|town|city)\s*:\s*([^,]+)/i);
  if (labelled) return candidate(labelled[1]) ?? address;
  const parts = address.split(',').map(part => part.trim()).filter(Boolean);
  if (!nonLocality.test(parts[0] ?? '')) return address;
  const index = nonLocality.test(parts[1] ?? '') ? 2 : 1;
  return candidate(parts[index] ?? '') ?? address;
}
