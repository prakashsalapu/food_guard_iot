import { z } from 'zod';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';
import { pointSchema } from '../database/geography.js';

let windowStart = Date.now();
let requests = 0;
let dayStart = Date.now();
let dailyRequests = 0;
function providerUrl(path: string) {
  if (!env.GEOCODING_BASE_URL || !env.GEOCODING_API_KEY) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Location service is not configured.');
  const base = new URL(env.GEOCODING_BASE_URL);
  if (base.origin !== 'https://api.geoapify.com') throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Expected a Geoapify service endpoint.');
  // Accept both the API root and the previously configured geocoding root.
  return new URL('/v1/' + path, base.origin);
}
function consumeBudget() {
  if (Date.now() - dayStart >= 86_400_000) { dayStart = Date.now(); dailyRequests = 0; }
  if (dailyRequests >= 1000) throw new AuthError(429, 'RATE_LIMITED', 'Daily location-service budget reached.');
  if (Date.now() - windowStart >= 60_000) { windowStart = Date.now(); requests = 0; }
  if (requests >= 30) throw new AuthError(429, 'RATE_LIMITED', 'Location service is busy. Please retry shortly.');
  requests++;
  dailyRequests++;
}

export async function autocompleteAddress(text: string) {
  if (!env.GEOCODING_BASE_URL || !env.GEOCODING_API_KEY) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Address search is not configured.');
  consumeBudget();
  const url = providerUrl('geocode/autocomplete');
  url.search = new URLSearchParams({ text, format: 'json', lang: 'en', limit: '5', apiKey: env.GEOCODING_API_KEY }).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error('Provider unavailable');
    return z.object({ results: z.array(z.object({ formatted: z.string().min(1).max(1000), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), result_type: z.string().optional(), rank: z.object({ confidence: z.number().optional(), match_type: z.string().optional() }).optional() })).max(5) }).parse(await response.json()).results.map(result => ({ address: result.formatted, point: { lat: result.lat, lng: result.lon }, reliable: (result.rank?.confidence ?? 0) >= 0.9 && result.rank?.match_type === 'full_match' && ['building', 'amenity'].includes(result.result_type ?? '') }));
  } catch { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Address search is unavailable.'); }
}

export async function roadRoute(from: z.infer<typeof pointSchema>, to: z.infer<typeof pointSchema>) {
  const url = providerUrl('routing');
  consumeBudget();
  url.search = new URLSearchParams({ waypoints: `${from.lat},${from.lng}|${to.lat},${to.lng}`, mode: 'drive', apiKey: env.GEOCODING_API_KEY! }).toString();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error('Provider unavailable');
    const coordinate = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
    const data = z.object({ features: z.array(z.object({ properties: z.object({ distance: z.number().nonnegative(), time: z.number().nonnegative() }), geometry: z.object({ type: z.literal('MultiLineString'), coordinates: z.array(z.array(coordinate)) }) })).min(1) }).parse(await response.json());
    const feature = data.features[0]!;
    return { distanceM: feature.properties.distance, durationSeconds: feature.properties.time, lines: feature.geometry.coordinates.map(line => line.map(([lng, lat]) => ({ lat, lng }))) };
  } catch { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Road route is unavailable.'); }
}

export async function reverseGeocode(point: z.infer<typeof pointSchema>) {
  if (!env.GEOCODING_BASE_URL || !env.GEOCODING_API_KEY) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Automatic address lookup is not configured.');
  consumeBudget();
  const url = providerUrl('geocode/reverse');
  url.search = new URLSearchParams({ format: 'json', lat: String(point.lat), lon: String(point.lng), lang: 'en', apiKey: env.GEOCODING_API_KEY }).toString();
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error('Provider unavailable');
    const data: unknown = await response.json();
    const result = z.object({ results: z.array(z.object({ formatted: z.string().trim().min(1).max(1000) })).min(1) }).safeParse(data);
    if (!result.success) throw new Error('Invalid provider response');
    return result.data.results[0]!.formatted;
  } catch {
    throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Automatic address lookup is unavailable. Enter the address manually.');
  }
}
