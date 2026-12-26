import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Canvas from './MapCanvas';

const maps = vi.hoisted(() => {
  const options = vi.fn();
  const cameraMode = { vector: false, zoom: 12 };
  const moveCamera = vi.fn();
  const fitBounds = vi.fn();
  const setCenter = vi.fn();
  const setZoom = vi.fn();
  const panTo = vi.fn();
  const marker = vi.fn();
  const polyline = vi.fn();
  const setPosition = vi.fn();
  const setIcon = vi.fn();
  const advanced = vi.fn();
  const advancedInstances: AdvancedMarkerElement[] = [];
  class AdvancedMarkerElement {
    map: unknown;
    position: unknown;
    title: string;
    firstElementChild: Element | null = null;
    constructor(options: { map: unknown; position: unknown; title: string }) { this.map = options.map; this.position = options.position; this.title = options.title; advanced(options); advancedInstances.push(this); }
    append(element: Element) { this.firstElementChild = element; }
  }
  const importLibrary = vi.fn(async () => ({ AdvancedMarkerElement }));
  class Map {
    constructor(_host: unknown, config: unknown) { options(config); }
    fitBounds = fitBounds;
    setCenter = setCenter;
    setZoom = setZoom;
    panTo = panTo;
    setHeading = vi.fn();
    getZoom = () => cameraMode.zoom;
    getCenter = () => ({ lat: () => 11, lng: () => 21 });
    getHeading = () => 35;
    getTilt = () => 20;
    getRenderingType = () => cameraMode.vector ? 'VECTOR' : 'RASTER';
    moveCamera = moveCamera;
    setTilt = vi.fn();
    addListener = vi.fn();
  }
  class Bounds {
    extend = vi.fn();
    union = vi.fn();
    isEmpty = () => false;
    getCenter = () => ({ lat: 1, lng: 2 });
  }
  class Marker { setMap = vi.fn(); setPosition = setPosition; setTitle = vi.fn(); setIcon = setIcon; getPosition = () => null; constructor(options: unknown) { marker(options); } }
  class Polyline { setMap = vi.fn(); constructor(options: unknown) { polyline(options); } }
  return { cameraMode, moveCamera, options, fitBounds, setCenter, setZoom, panTo, marker, polyline, setPosition, setIcon, advanced, advancedInstances, importLibrary, google: { importLibrary, Size: class { constructor(public width: number, public height: number) {} }, Point: class { constructor(public x: number, public y: number) {} }, Map, LatLngBounds: Bounds, Marker, Polyline, SymbolPath: { CIRCLE: 0 }, event: { clearInstanceListeners: vi.fn(), addListenerOnce: vi.fn(() => ({ remove: vi.fn() })) } } };
});
vi.mock('../lib/google-maps', async importOriginal => ({ ...await importOriginal<object>(), loadGoogleMaps: () => Promise.resolve(maps.google), onMapsFailure: () => () => {} }));
afterEach(() => { maps.cameraMode.vector = false; maps.cameraMode.zoom = 12; cleanup(); delete document.documentElement.dataset.theme; vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('recreates a themed delivery map with its camera and route intact', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'test-map-id');
  const start = maps.options.mock.calls.length;
  const markerStart = maps.advanced.mock.calls.length;
  const markers = [{ point: { lat: 10, lng: 20 }, label: 'Pickup', color: 'green', kind: 'pickup' as const }];
  const route = [[{ lat: 10, lng: 20 }, { lat: 11, lng: 21 }]];
  render(<Canvas markers={markers} routeLines={route} viewportKey="delivery" />);
  await waitFor(() => expect(maps.options.mock.calls.length).toBe(start + 1));
  await waitFor(() => expect(maps.advanced.mock.calls.length).toBe(markerStart + 1));
  document.documentElement.dataset.theme = 'dark';
  await waitFor(() => expect(maps.options.mock.calls.length).toBe(start + 2));
  expect(maps.options).toHaveBeenLastCalledWith(expect.objectContaining({ colorScheme: 'DARK', mapId: 'test-map-id', center: { lat: 11, lng: 21 }, zoom: 12, heading: 35, tilt: 20 }));
  await waitFor(() => expect(maps.polyline).toHaveBeenLastCalledWith(expect.objectContaining({ path: route[0], strokeColor: '#70b5ff' })));
  await waitFor(() => expect(maps.advanced.mock.calls.length).toBe(markerStart + 2));
  expect(maps.advancedInstances.at(-1)?.position).toEqual({ lat: 10, lng: 20 });
});

it('keeps the delivery viewport stable across marker and route refreshes, and recenters on the volunteer', async () => {
  vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', '');
  vi.stubGlobal('google', { maps: maps.google });
  const markers = (lat: number) => [{ point: { lat: 10, lng: 20 }, label: 'Pickup', color: 'green', kind: 'pickup' as const }, { point: { lat, lng: 21 }, label: 'Volunteer', color: 'red', kind: 'volunteer' as const, stale: true }];
  const route = (lat: number) => [[{ lat: 10, lng: 20 }, { lat, lng: 21 }]];
  const view = render(<Canvas markers={markers(11)} routeLines={route(11)} viewportKey="delivery:pickup" recenterRequest={0} />);
  await waitFor(() => expect(maps.fitBounds).toHaveBeenCalledTimes(1));
  expect(maps.options).toHaveBeenCalledWith(expect.objectContaining({ disableDefaultUI: true, fullscreenControl: false, cameraControl: false, zoomControl: false }));
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Delivery locations map' }));
  view.rerender(<Canvas markers={markers(11)} routeLines={route(11)} viewportKey="delivery:pickup" recenterRequest={0} />);
  view.rerender(<Canvas markers={markers(12)} routeLines={route(12)} viewportKey="delivery:pickup" recenterRequest={0} />);
  expect(maps.setPosition).toHaveBeenCalledWith({ lat: 12, lng: 21 });
  expect(maps.polyline).toHaveBeenCalledWith(expect.objectContaining({ path: route(12)[0] }));
  expect(maps.fitBounds).toHaveBeenCalledTimes(1);
  expect(maps.fitBounds).toHaveBeenCalledWith(expect.anything(), { top: 64, right: 88, bottom: 72, left: 48 });
  expect(maps.setCenter).not.toHaveBeenCalled();
  expect(maps.setZoom).not.toHaveBeenCalled();
  view.rerender(<Canvas markers={markers(12)} routeLines={route(12)} viewportKey="delivery:pickup" recenterRequest={1} />);
  expect(maps.fitBounds).toHaveBeenCalledTimes(1);
  expect(maps.panTo).toHaveBeenLastCalledWith({ lat: 12, lng: 21 });
  expect(maps.setZoom).toHaveBeenLastCalledWith(18);
  view.rerender(<Canvas markers={markers(12)} routeLines={route(12)} viewportKey="delivery:dropoff" recenterRequest={1} />);
  expect(maps.fitBounds).toHaveBeenCalledTimes(1);
});

it('does not recenter when a route arrives after the user moves the map', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  const markers = [{ point: { lat: 10, lng: 20 }, label: 'Pickup', color: 'green' }, { point: { lat: 11, lng: 21 }, label: 'Destination', color: 'blue' }];
  const view = render(<Canvas markers={markers} viewportKey="delivery:pickup" />);
  await waitFor(() => expect(maps.fitBounds).toHaveBeenCalledTimes(1));
  fireEvent.wheel(screen.getByRole('region', { name: 'Delivery locations map' }));
  view.rerender(<Canvas markers={[...markers]} routeLines={[[markers[0].point, markers[1].point]]} viewportKey="delivery:pickup" />);
  expect(maps.fitBounds).toHaveBeenCalledTimes(1);
});

it('fits a route that arrives after the initial markers when the user has not moved the map', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  const markers = [{ point: { lat: 10, lng: 20 }, label: 'Pickup', color: 'green' }, { point: { lat: 11, lng: 21 }, label: 'Destination', color: 'blue' }];
  const view = render(<Canvas markers={markers} viewportKey="delivery:pickup" />);
  await waitFor(() => expect(maps.fitBounds).toHaveBeenCalledTimes(1));
  view.rerender(<Canvas markers={[...markers]} routeLines={[[markers[0].point, markers[1].point]]} viewportKey="delivery:pickup" />);
  expect(maps.fitBounds).toHaveBeenCalledTimes(2);
  view.rerender(<Canvas markers={[...markers]} routeLines={[[markers[0].point, markers[1].point]]} viewportKey="delivery:pickup" />);
  expect(maps.fitBounds).toHaveBeenCalledTimes(2);
});

it.each(['donor', 'orphanage'])('keeps the %s delivery viewport stable through GPS and route updates', async role => {
  vi.stubGlobal('google', { maps: maps.google });
  const markers = (lat: number) => [{ point: { lat: 10, lng: 20 }, label: 'Pickup', color: 'green' }, { point: { lat, lng: 21 }, label: 'Volunteer', color: 'red' }];
  const key = `${role}:delivery:pickup:10:20:11:21`;
  const view = render(<Canvas markers={markers(11)} viewportKey={key} />);
  await waitFor(() => expect(maps.fitBounds).toHaveBeenCalledTimes(1));
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Delivery locations map' }));
  view.rerender(<Canvas markers={markers(12)} routeLines={[[{ lat: 10, lng: 20 }, { lat: 12, lng: 21 }]]} viewportKey={key} />);
  expect(maps.fitBounds).toHaveBeenCalledTimes(1);
  expect(maps.setPosition).toHaveBeenCalledWith({ lat: 12, lng: 21 });
});


it('updates an existing delivery marker and distinguishes stale GPS', async () => {
  vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', '');
  vi.stubGlobal('google', { maps: maps.google });
  const start = maps.marker.mock.calls.length;
  const view = render(<Canvas markers={[{ point: { lat: 10, lng: 20 }, label: 'Volunteer ? Live GPS', color: 'green', kind: 'volunteer', stale: false }]} viewportKey="delivery" />);
  await waitFor(() => expect(maps.marker.mock.calls.length).toBe(start + 1));
  view.rerender(<Canvas markers={[{ point: { lat: 11, lng: 21 }, label: 'Volunteer ? Stale GPS', color: 'green', kind: 'volunteer', stale: true }]} viewportKey="delivery" />);
  expect(maps.marker.mock.calls.length).toBe(start + 1);
  expect(maps.setPosition).toHaveBeenCalledWith({ lat: 11, lng: 21 });
  const icon = maps.setIcon.mock.lastCall?.[0] as { url: string };
  expect(decodeURIComponent(icon.url)).toContain('>Stale</text>');
});


it('uses the configured vector roadmap and updates advanced GPS markers without recreating them', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'test-map-id');
  const before = maps.advanced.mock.calls.length;
  const view = render(<Canvas markers={[{ point: { lat: 10, lng: 20 }, label: 'Live GPS', color: 'green', kind: 'volunteer' }]} viewportKey="delivery" />);
  await waitFor(() => expect(maps.advanced.mock.calls.length).toBe(before + 1));
  expect(maps.options).toHaveBeenLastCalledWith(expect.objectContaining({ mapId: 'test-map-id', mapTypeId: 'roadmap', colorScheme: 'LIGHT', renderingType: 'VECTOR', heading: 0, cameraControl: false, headingInteractionEnabled: true, tiltInteractionEnabled: true }));
  view.rerender(<Canvas markers={[{ point: { lat: 11, lng: 21 }, label: 'Stale GPS', color: 'green', kind: 'volunteer', stale: true }]} viewportKey="delivery" />);
  expect(maps.advanced.mock.calls.length).toBe(before + 1);
  expect(maps.advanced).toHaveBeenCalledWith(expect.objectContaining({ anchorLeft: '-50%', anchorTop: '-77.78%' }));
  expect(maps.advancedInstances.at(-1)?.position).toEqual({ lat: 11, lng: 21 });
  expect(maps.advancedInstances.at(-1)?.title).toBe('Stale GPS');
});


it('keeps delivery markers available when the advanced marker library cannot load', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', 'test-map-id');
  maps.importLibrary.mockRejectedValueOnce(new Error('library unavailable'));
  const before = maps.marker.mock.calls.length;
  render(<Canvas markers={[{ point: { lat: 10, lng: 20 }, label: 'Pickup', color: 'orange', kind: 'pickup' }]} viewportKey="delivery" />);
  await waitFor(() => expect(maps.marker.mock.calls.length).toBe(before + 1));
});


it('retains the existing route polyline when only a rider position changes', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  vi.stubEnv('VITE_GOOGLE_MAPS_MAP_ID', '');
  const line = [[{ lat: 10, lng: 20 }, { lat: 12, lng: 21 }]];
  const before = maps.polyline.mock.calls.length;
  const marker = (lat: number) => [{ point: { lat, lng: 21 }, label: 'Rider', color: 'green' }];
  const view = render(<Canvas markers={marker(10)} routeLines={line} viewportKey="delivery" />);
  await waitFor(() => expect(maps.polyline.mock.calls.length).toBe(before + 1));
  view.rerender(<Canvas markers={marker(11)} routeLines={line} viewportKey="delivery" />);
  expect(maps.polyline.mock.calls.length).toBe(before + 1);
});

 it('resumes following after an explicit fresh rider recenter without fitting a late route', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  const marker = (lat: number) => [{ point: { lat, lng: 21 }, label: 'Rider', color: 'green', kind: 'volunteer' as const }];
  const view = render(<Canvas markers={marker(10)} viewportKey="delivery" follow recenterRequest={0} />);
  await waitFor(() => expect(maps.panTo).toHaveBeenCalledWith({ lat: 10, lng: 21 }));
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Delivery locations map' }));
  view.rerender(<Canvas markers={marker(11)} viewportKey="delivery" follow recenterRequest={1} recenterPoint={{ lat: 12, lng: 22 }} />);
  expect(maps.panTo).toHaveBeenLastCalledWith({ lat: 12, lng: 22 });
  expect(maps.setZoom).toHaveBeenLastCalledWith(18);
  view.rerender(<Canvas markers={marker(13)} routeLines={[[{ lat: 10, lng: 20 }, { lat: 13, lng: 21 }]]} viewportKey="delivery" follow recenterRequest={1} recenterPoint={{ lat: 12, lng: 22 }} />);
  expect(maps.panTo).toHaveBeenLastCalledWith({ lat: 13, lng: 21 });
  expect(maps.fitBounds).not.toHaveBeenCalled();
 });
it('adapts vector driving zoom smoothly to speed and suspends for manual gestures', async () => {
  vi.stubGlobal('google', { maps: maps.google });
  maps.cameraMode.vector = true;
  let frame!: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const marker = (speed: number, lat = 10) => [{ point: { lat, lng: 21 }, label: 'Rider', color: 'blue', kind: 'volunteer' as const, heading: 0, speed }];
  const view = render(<Canvas markers={marker(0)} follow recenterRequest={0} />);
  await waitFor(() => expect(frame).toBeDefined());
  frame(performance.now() + 1000);
  expect(maps.moveCamera).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 19, tilt: 50, heading: 0 }));
  const ahead = maps.moveCamera.mock.lastCall![0].center;
  expect(ahead.lat).toBeGreaterThan(10);
  maps.cameraMode.zoom = 19;
  view.rerender(<Canvas markers={marker(15)} follow recenterRequest={0} />);
  frame(performance.now() + 1000);
  expect(maps.moveCamera.mock.lastCall![0].zoom).toBeCloseTo(18.65);
  const count = maps.moveCamera.mock.calls.length;
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Delivery locations map' }));
  view.rerender(<Canvas markers={marker(15, 10.001)} follow recenterRequest={0} />);
  expect(maps.moveCamera).toHaveBeenCalledTimes(count);
  expect(maps.fitBounds).not.toHaveBeenCalled();
});
