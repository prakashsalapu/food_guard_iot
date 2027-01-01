// EXPO_PUBLIC values are embedded in the app and must never contain secrets.
import { boundedFetch, requestFeedback } from './session-lifecycle';
const configured = process.env.EXPO_PUBLIC_API_URL;
export function apiRoot(): string {
  if (!configured) throw new Error('FoodGuard is temporarily unavailable. Please try again later.');
  let url: URL;
  try { url = new URL(configured); } catch { throw new Error('FoodGuard is temporarily unavailable. Please try again later.'); }
  if (url.username || url.password || url.search || url.hash || !['http:', 'https:'].includes(url.protocol)) throw new Error('FoodGuard is temporarily unavailable. Please try again later.');
  if (!__DEV__ && url.protocol !== 'https:') throw new Error('FoodGuard is temporarily unavailable. Please try again later.');
  return url.toString().replace(/\/+$/, '');
}
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('..') || path.includes('\\')) throw new Error('API path must be relative.');
  const response = await boundedFetch(`${apiRoot()}${path}`, { ...options, headers: { Accept: 'application/json', ...options.headers } });
  if (!response.ok) throw new ApiError(response.status, requestFeedback(response.status));
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
