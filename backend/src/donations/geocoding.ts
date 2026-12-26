import { z } from 'zod';
import { env } from '../config/env.js';
import { AuthError } from '../auth/service.js';
import { pointSchema } from '../database/geography.js';
import pino from 'pino';
const routeLogger = pino();

type Point = z.infer<typeof pointSchema>;
// A provider quota denial must not be retried independently by every delivery/role.
const providerCooldown = new Map<string, number>();
let windowStart = Date.now(), requests = 0, dayStart = Date.now(), dailyRequests = 0;
function consumeBudget() {
  if (Date.now() - dayStart >= 86400000) { dayStart = Date.now(); dailyRequests = 0; }
  if (dailyRequests >= 1000) throw new AuthError(429, 'RATE_LIMITED', 'Daily location-service budget reached.');
  if (Date.now() - windowStart >= 60000) { windowStart = Date.now(); requests = 0; }
  if (requests >= 30) throw new AuthError(429, 'RATE_LIMITED', 'Location service is busy. Please retry shortly.');
  requests++; dailyRequests++;
}
async function google(url: string, mask: string, body?: object): Promise<unknown> {
  const key = env.GOOGLE_MAPS_SERVER_API_KEY;
  if (!key) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Google location service is not configured.');
  const service = new URL(url).hostname;
  if ((providerCooldown.get(service) ?? 0) > Date.now()) throw new AuthError(429, 'RATE_LIMITED', 'Google location service quota reached. Please try again later.');
  consumeBudget();
  try {
    const response = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) {
      const failure = z.object({ error: z.object({ status: z.string().regex(/^[A-Z_]+$/).optional(), details: z.array(z.object({ reason: z.string().regex(/^[A-Z_]+$/).optional(), metadata: z.object({ quota_limit: z.string().regex(/^[A-Za-z]+$/).optional(), quota_limit_value: z.string().regex(/^\d+$/).optional() }).optional() })).optional() }) }).safeParse(await response.clone().json().catch(() => null));
      routeLogger.warn({ service, providerStatus: response.status, providerCode: failure.success ? failure.data.error.status : undefined, quota: failure.success ? failure.data.error.details?.map(item => ({ reason: item.reason, ...item.metadata })) : undefined }, 'Google location provider rejected request');
    }
    if (response.status === 429) {
      providerCooldown.set(service, Date.now() + 60000);
      throw new AuthError(429, 'RATE_LIMITED', 'Google location service quota reached. Please try again later.');
    }
    if (!response.ok) throw new Error('Provider unavailable');
    return await response.json();
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Google location service is unavailable. Please try again.');
  }
}
const result = z.object({ formattedAddress: z.string().trim().min(1).max(500), location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }), granularity: z.string().optional() });
// Retain the existing search response for older clients; the current picker uses Places directly.
export async function autocompleteAddress(text: string) {
  const data = await google(`https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(text)}`, 'results.formattedAddress,results.location,results.granularity');
  const parsed = z.object({ results: z.array(result).optional() }).safeParse(data);
  if (!parsed.success) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Address search is unavailable.');
  return (parsed.data.results ?? []).slice(0, 5).map(item => ({ address: item.formattedAddress, point: { lat: item.location.latitude, lng: item.location.longitude }, reliable: item.granularity === 'ROOFTOP' }));
}
export async function reverseGeocode(point: Point) {
  const data = await google(`https://geocode.googleapis.com/v4/geocode/location/${point.lat},${point.lng}`, 'results.formattedAddress');
  const parsed = z.object({ results: z.array(z.object({ formattedAddress: z.string().trim().min(1).max(500) })).optional() }).safeParse(data);
  if (!parsed.success) throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'Automatic address lookup is unavailable.');
  const address = parsed.data.results?.[0]?.formattedAddress;
  if (!address) throw new AuthError(422, 'VALIDATION_ERROR', 'No address was found for this point. Try a nearby point or search for a village or landmark.');
  return address;
}
function decodePolyline(encoded: string): Point[] {
  let index = 0, lat = 0, lng = 0;
  const points: Point[] = [];
  function read() {
    let value = 0, shift = 0, byte: number;
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid route');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Invalid route');
      value |= (byte & 31) << shift; shift += 5;
    } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  }
  while (index < encoded.length) {
    lat += read(); lng += read();
    points.push(pointSchema.parse({ lat: lat / 1e5, lng: lng / 1e5 }));
  }
  if (points.length < 2) throw new Error('Empty route');
  return points;
}
export async function roadRoute(from: Point, to: Point, languageCode: 'en-IN' | 'te-IN' = 'en-IN') {
  const data = await google('https://routes.googleapis.com/directions/v2:computeRoutes', 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.navigationInstruction,routes.legs.steps.startLocation,routes.legs.steps.endLocation', {
    origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } }, destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } }, travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', languageCode,
  });
  try {
    const parsed = z.object({ routes: z.array(z.object({ distanceMeters: z.number().nonnegative().default(0), duration: z.string().regex(/^\d+(?:\.\d+)?s$/), polyline: z.object({ encodedPolyline: z.string().min(1) }), legs: z.array(z.object({ steps: z.array(z.object({ distanceMeters: z.number().nonnegative().optional(), navigationInstruction: z.object({ instructions: z.string().optional(), maneuver: z.string().optional() }).optional(), startLocation: z.object({ latLng: z.object({ latitude: z.number(), longitude: z.number() }) }).optional(), endLocation: z.object({ latLng: z.object({ latitude: z.number(), longitude: z.number() }) }).optional() })).optional() })).optional() })).optional() }).parse(data);
    const route = parsed.routes?.[0];
    if (!route) throw new Error('No route');
    return { distanceM: route.distanceMeters, durationSeconds: Number(route.duration.slice(0, -1)), lines: [decodePolyline(route.polyline.encodedPolyline)], steps: (route.legs ?? []).flatMap(leg => (leg.steps ?? []).map(step => ({ instruction: step.navigationInstruction?.instructions ?? '', maneuver: step.navigationInstruction?.maneuver ?? '', distanceM: step.distanceMeters ?? 0, end: step.endLocation ? { lat: step.endLocation.latLng.latitude, lng: step.endLocation.latLng.longitude } : undefined }))) };
  } catch { throw new AuthError(503, 'TEMPORARILY_UNAVAILABLE', 'No road route is available for these locations.'); }
}
