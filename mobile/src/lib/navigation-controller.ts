import { distance, bearing, routeProgress } from './navigation.ts';
import type { RoadRoute, RoutePoint } from './road-route.ts';

export type NavigationFix = RoutePoint & { capturedAt: string; accuracyM: number; stale: boolean };
export function navigationDestination(status: string): 'pickup' | 'dropoff' {
  return status === 'ASSIGNED' ? 'pickup' : 'dropoff';
}
export function navigationInitialLocation(status: string, point: RoutePoint | null, delivery: { pickupLat?: number; pickupLng?: number; dropoffLat?: number; dropoffLng?: number }): RoutePoint | null {
  if (point) return point;
  const pickup = navigationDestination(status) === 'pickup';
  const lat = pickup ? delivery.pickupLat : delivery.dropoffLat;
  const lng = pickup ? delivery.pickupLng : delivery.dropoffLng;
  return lat != null && lng != null ? { lat, lng } : null;
}
/** One controller per accepted route. Geometry progress never crosses an untravelled segment. */
export function createNavigationController() {
  let identity = '', previous: NavigationFix | undefined, along = 0, heading: number | undefined;
  let headingOrigin: NavigationFix | undefined;
  let deviations = 0, lastReroute = 0;
  const announced = new Set<string>();
  return {
    reset() { identity = ''; previous = undefined; headingOrigin = undefined; along = 0; heading = undefined; deviations = 0; announced.clear(); },
    update(route: RoadRoute, fix: NavigationFix, now = Date.now(), voiceEnabled = true) {
      const id = route.destination + route.calculatedAt;
      if (identity !== id) { identity = id; previous = undefined; headingOrigin = undefined; along = 0; heading = undefined; deviations = 0; announced.clear(); }
      const stamp = Date.parse(fix.capturedAt), age = now - stamp;
      if (fix.stale || !Number.isFinite(age) || age < -30000 || age > 15000 || !Number.isFinite(fix.accuracyM) || fix.accuracyM < 0 || fix.accuracyM > 50 || !Number.isFinite(fix.lat) || Math.abs(fix.lat) > 90 || !Number.isFinite(fix.lng) || Math.abs(fix.lng) > 180) return;
      const seconds = previous ? (stamp - Date.parse(previous.capturedAt)) / 1000 : 0;
      if (previous && seconds <= 0) return;
      const moved = previous ? distance(previous, fix) : 0;
      if (previous && moved > 55 * seconds + fix.accuracyM + previous.accuracyM) return;
      const speed = seconds > 0 ? moved / seconds : 0;
      const progress = routeProgress(fix, route.lines.flat(), route.steps ?? [], route.durationSeconds, { min: Math.max(0, along - 15), max: previous ? along + moved + fix.accuracyM * 2 + 30 : 100 });
      if (!progress) return;
      const headingElapsed = headingOrigin ? (stamp - Date.parse(headingOrigin.capturedAt)) / 1000 : 0;
      const headingMoved = headingOrigin ? distance(headingOrigin, fix) : 0;
      if (headingOrigin && fix.accuracyM <= 20 && headingOrigin.accuracyM <= 20 && headingElapsed > 0 && headingMoved / headingElapsed >= 0.5 && headingMoved > Math.max(5, fix.accuracyM + headingOrigin.accuracyM)) {
        const next = bearing(headingOrigin, fix);
        heading = heading == null ? next : (heading + ((next - heading + 540) % 360 - 180) * 0.35 + 360) % 360;
        headingOrigin = fix;
      } else if (!headingOrigin || headingElapsed >= 20) {
        headingOrigin = fix;
      }
      previous = fix;
      const offRoute = progress.offRouteM > Math.max(35, fix.accuracyM * 2);
      deviations = offRoute && fix.accuracyM <= 25 && moved >= 2 ? deviations + 1 : offRoute ? deviations : 0;
      const reroute = deviations >= 3 && now - lastReroute >= 60000;
      if (reroute) { lastReroute = now; deviations = 0; }
      if (!offRoute) along = Math.max(along, progress.alongM);
      const stable = routeProgress(fix, route.lines.flat(), route.steps ?? [], route.durationSeconds, { min: along, max: Math.max(along, progress.alongM) + 1 }) ?? progress;
      const end = route.lines.at(-1)?.at(-1);
      const nearArrival = !offRoute && fix.accuracyM <= 20 && !!end && distance(fix, end) + fix.accuracyM <= 50 && stable.remainingM <= 50;
      const phase = nearArrival ? 'arrival' : (stable.stepDistance ?? Infinity) <= Math.max(15, speed * 3) ? 'now' : 'advance';
      const voiceKey = `${stable.stepIndex}:${phase}`;
      const canSpeak = !offRoute && (nearArrival || (!!stable.step?.instruction && (stable.stepDistance ?? Infinity) <= Math.max(100, speed * 12)));
      let announcement: string | undefined;
      if (voiceEnabled && canSpeak && !announced.has(voiceKey)) { announced.add(voiceKey); announcement = nearArrival ? 'Approaching the destination. Confirm arrival in FoodGuard.' : stable.step!.instruction; }
      // This connector distinguishes measured GPS from the provider's snapped road;
      // it is never presented as a replacement road or an off-route shortcut.
      const connectorGap = distance(fix, stable.remainingLine[0]!);
      const connectorLine: RoutePoint[] = !offRoute && fix.accuracyM <= 20 && connectorGap > 1 && connectorGap <= 35
        ? [{ lat: fix.lat, lng: fix.lng }, stable.remainingLine[0]!] : [];
      return { ...stable, connectorLine, heading, speed, offRoute, reroute, nearArrival, announcement };
    },
  };
}
