import { describe, expect, it } from 'vitest';
import { advanceOffRoute, routeProgress } from './navigation';

describe('navigation progress', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 }, { lat: 0.001, lng: 0.001 }];
  const steps = [{ instruction: 'Go straight', maneuver: 'STRAIGHT', distanceM: 111 }, { instruction: 'Turn left', maneuver: 'TURN_LEFT', distanceM: 111 }];
  it('advances distance and maneuvers as simulated fixes move along the route', () => {
    const first = routeProgress({ lat: 0, lng: 0.0002 }, line, steps, 120)!;
    const next = routeProgress({ lat: 0.0004, lng: 0.001 }, line, steps, 120)!;
    expect(first.step?.instruction).toBe('Turn left');
    expect(next.step?.instruction).toBe('Turn left');
    expect(first.stepDistance).toBeGreaterThan(50);
    expect(first.remainingLine[0]!.lng).toBeCloseTo(0.0002);
    expect(next.remainingLine[0]!.lat).toBeCloseTo(0.0004);
    expect(next.remainingLine).toHaveLength(2);
    expect(next.remainingM).toBeLessThan(first.remainingM);
    expect(next.seconds).toBeLessThan(first.seconds);
  });
  it('reports a meaningful distance from the route after a wrong turn', () => {
    expect(routeProgress({ lat: 0.001, lng: 0 }, line, steps, 120)!.offRouteM).toBeGreaterThan(90);
  });
  it('keeps departure and upcoming instruction indices aligned and uses actual maneuver endpoints', () => {
    const located = steps.map((step, index) => ({ ...step, distanceM: 9999, end: line[index + 1] }));
    const departure = routeProgress(line[0]!, line, located, 120)!;
    expect(departure.stepIndex).toBe(0);
    expect(departure.step?.instruction).toBe('Go straight');
    const approaching = routeProgress({ lat: 0, lng: 0.0008 }, line, located, 120)!;
    expect(approaching.stepIndex).toBe(1);
    expect(approaching.step?.instruction).toBe('Turn left');
    expect(approaching.stepDistance).toBeGreaterThan(15);
    expect(approaching.stepDistance).toBeLessThan(30);
  });
});

it('requires repeated accurate off-route readings and respects the route request cooldown', () => {
  let state = advanceOffRoute(0, 80, 10, 0, 0, 100000);
  expect(state.reroute).toBe(false);
  state = advanceOffRoute(state.count, 80, 10, 0, 0, 101000);
  expect(state.reroute).toBe(false);
  state = advanceOffRoute(state.count, 80, 10, 0, 0, 102000);
  expect(state.reroute).toBe(true);
  expect(advanceOffRoute(2, 80, 10, 102000, 0, 103000).reroute).toBe(false);
  expect(advanceOffRoute(2, 20, 10, 0, 0, 100000).count).toBe(0);
  expect(advanceOffRoute(2, 80, 45, 0, 0, 100000).count).toBe(0);
  expect(advanceOffRoute(2, 36, 10, 0, 0, 15000).reroute).toBe(true);
  expect(advanceOffRoute(2, 36, 10, 0, 0, 14999).reroute).toBe(false);
  expect(advanceOffRoute(2, 80, 26, 0, 0, 100000).count).toBe(0);
});
