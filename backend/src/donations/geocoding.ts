import { z } from 'zod';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';
import { pointSchema } from '../database/geography.js';

export async function reverseGeocode(point: z.infer<typeof pointSchema>) {
  if (!env.GEOCODING_BASE_URL) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Automatic address lookup is not configured. Enter the address manually.');
  const base = env.GEOCODING_BASE_URL.endsWith('/') ? env.GEOCODING_BASE_URL : env.GEOCODING_BASE_URL + '/';
  const url = new URL('reverse', base);
  url.search = new URLSearchParams({ format: 'jsonv2', lat: String(point.lat), lon: String(point.lng), 'accept-language': 'en' }).toString();
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'en', 'User-Agent': 'FoodGuard/1.0', ...(env.GEOCODING_API_KEY ? { Authorization: `Bearer ${env.GEOCODING_API_KEY}` } : {}) }, signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error('Provider unavailable');
    const data: unknown = await response.json();
    const result = z.object({ display_name: z.string().trim().min(1).max(1000) }).safeParse(data);
    if (!result.success) throw new Error('Invalid provider response');
    return result.data.display_name;
  } catch {
    throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Automatic address lookup is unavailable. Enter the address manually.');
  }
}
