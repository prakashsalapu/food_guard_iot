import type { RoutePoint as Point } from './road-route.ts';

export type NavigationStep = { instruction: string; maneuver: string; distanceM: number; end?: Point };
const radius = 6371000;
export function bearing(from: Point, to: Point) {
  const rad = Math.PI / 180, delta = (to.lng - from.lng) * rad;
  return (Math.atan2(Math.sin(delta) * Math.cos(to.lat * rad), Math.cos(from.lat * rad) * Math.sin(to.lat * rad) - Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(delta)) / rad + 360) % 360;
}
export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(x)));
}
export function routeProgress(point: Point, line: Point[], steps: NavigationStep[], duration: number, window?: { min: number; max: number }) {
  if (line.length < 2) return undefined;
  const segments = line.slice(1).map((p, i) => distance(line[i]!, p));
  let best = Infinity, along = 0, nearestAlong = 0, nearestIndex = 0, nearestPoint = line[0]!;
  for (let i = 0; i < segments.length; i++) {
    const a = line[i]!, b = line[i + 1]!;
    const scale = Math.cos(point.lat * Math.PI / 180);
    const dx = (b.lng - a.lng) * scale, dy = b.lat - a.lat;
    const length = dx * dx + dy * dy;
    if (window && (along + segments[i]! < window.min || along > window.max)) { along += segments[i]!; continue; }
    const minimum = window && segments[i]! > 0 ? Math.max(0, (window.min - along) / segments[i]!) : 0;
    const maximum = window && segments[i]! > 0 ? Math.min(1, (window.max - along) / segments[i]!) : 1;
    const t = length ? Math.max(minimum, Math.min(maximum, (((point.lng - a.lng) * scale * dx) + (point.lat - a.lat) * dy) / length)) : 0;
    const projection = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    const projectedAlong = along + segments[i]! * t;
    if (window && (projectedAlong < window.min || projectedAlong > window.max)) { along += segments[i]!; continue; }
    const gap = distance(point, projection);
    if (gap < best) { best = gap; nearestAlong = along + segments[i]! * t; nearestIndex = i; nearestPoint = projection; }
    along += segments[i]!;
  }
  if (!Number.isFinite(best)) return undefined;
  const remaining = Math.max(0, along - nearestAlong);
  let cumulative = 0, stepIndex = Math.max(0, steps.length - 1);
  for (let i = 0; i < steps.length; i++) {
    const end = steps[i]!.end;
    cumulative = end ? along - (routeProgress(end, line, [], 0)?.remainingM ?? along) : cumulative + steps[i]!.distanceM;
    if (cumulative > nearestAlong + 5) { stepIndex = i; break; }
  }
  const instructionIndex = stepIndex;
  const step = steps[instructionIndex];
  const stepDistance = step ? Math.max(0, cumulative - nearestAlong) : undefined;
  return { alongM: nearestAlong, remainingLine: [nearestPoint, ...line.slice(nearestIndex + 1)], offRouteM: best, remainingM: remaining, seconds: along > 0 ? duration * remaining / along : 0, step, stepDistance, stepIndex: instructionIndex };
}

export function advanceOffRoute(count: number, distanceM: number, accuracyM: number, lastRequest: number, routeUpdatedAt: number, now: number) {
  const next = accuracyM <= 25 && distanceM > Math.max(35, accuracyM * 2) ? count + 1 : 0;
  const reroute = next >= 3 && now - Math.max(lastRequest, routeUpdatedAt) >= 15000;
  return { count: reroute ? 0 : next, reroute };
}
