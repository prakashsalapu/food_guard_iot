export type RoutePoint = { lat: number; lng: number };
export type NavigationStep = { instruction: string; maneuver: string; distanceM: number; end?: RoutePoint };
export type RoadRoute = { distanceM: number; durationSeconds: number; lines: RoutePoint[][]; steps?: NavigationStep[]; source: 'volunteer'; destination: 'pickup' | 'dropoff'; calculatedAt: string; locationCapturedAt: string };
function point(value: unknown): value is RoutePoint {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<RoutePoint>;
  return typeof p.lat === 'number' && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && typeof p.lng === 'number' && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
}
export function parseRoadRoute(value: unknown, destination: 'pickup' | 'dropoff', attemptedAt: string): RoadRoute | null {
  if (!value || typeof value !== 'object') return null;
  const route = value as Partial<RoadRoute>;
  if (route.source !== 'volunteer' || route.destination !== destination || typeof route.distanceM !== 'number' || !Number.isFinite(route.distanceM) || route.distanceM < 0 || typeof route.durationSeconds !== 'number' || !Number.isFinite(route.durationSeconds) || route.durationSeconds < 0 || !Array.isArray(route.lines) || !route.lines.every(line => Array.isArray(line) && line.every(point)) || typeof route.calculatedAt !== 'string' || !Number.isFinite(Date.parse(route.calculatedAt)) || typeof route.locationCapturedAt !== 'string' || !Number.isFinite(Date.parse(route.locationCapturedAt)) || !Number.isFinite(Date.parse(attemptedAt)) || Date.parse(route.locationCapturedAt) < Date.parse(attemptedAt) - 60000) return null;
  const steps = Array.isArray(route.steps) ? route.steps.filter(step => step && typeof step.instruction === 'string' && step.instruction.length <= 1000 && typeof step.maneuver === 'string' && Number.isFinite(step.distanceM) && step.distanceM >= 0 && (!step.end || point(step.end))) : [];
  return { ...route, steps } as RoadRoute;
}
export function routeArrival(route: RoadRoute | null, now: number, remainingSeconds?: number): number | null {
  if (!route) return null;
  if (remainingSeconds !== undefined && (!Number.isFinite(remainingSeconds) || remainingSeconds < 0)) return null;
  const calculated = Date.parse(route.calculatedAt), location = Date.parse(route.locationCapturedAt);
  const locationAge = now - location, routeAge = now - calculated;
  const arrival = remainingSeconds === undefined ? calculated + route.durationSeconds * 1000 : now + remainingSeconds * 1000;
  return Number.isFinite(locationAge) && Number.isFinite(routeAge) && locationAge >= -30000 && locationAge < 60000 && routeAge >= -30000 && routeAge < 60000 && arrival >= now ? arrival : null;
}
export function freshRouteLocation(point: { capturedAt: string; stale: boolean; accuracyM: number }, now: number) {
  const age = now - Date.parse(point.capturedAt);
  return !point.stale && point.accuracyM <= 100 && Number.isFinite(age) && age >= -30000 && age < 55000;
}

/** A temporary tracking read failure does not invalidate an authorized, fresh fix. */
export function trackingLocationLive(point: { capturedAt: string; stale: boolean; accuracyM: number } | null, denied: boolean, now: number): boolean {
  return !!point && !denied && freshRouteLocation(point, now);
}
