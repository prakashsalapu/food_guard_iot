import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import LocationMap from './LocationMap';

const mock = vi.hoisted(() => {
  const listeners: Record<string, () => void> = {};
  const options = vi.fn();
  const panTo = vi.fn();
  const setZoom = vi.fn();
  class Map {
    constructor(_host: unknown, config: unknown) { options(config); }
    addListener(name: string, callback: () => void) { listeners[name] = callback; }
    getZoom() { return 14; }
    getRenderingType() { return 'RASTER'; }
    setTilt = vi.fn();
    getCenter() { return { lat: () => 17.12345678, lng: () => 78.12345678 }; }
    panTo = panTo;
    setZoom = setZoom;
  }
  return { listeners, panTo, setZoom, options, maps: { Map, event: { clearInstanceListeners: vi.fn() } } };
});
vi.mock('../lib/google-maps', async importOriginal => ({ ...await importOriginal<object>(), loadGoogleMaps: () => Promise.resolve(mock.maps), onMapsFailure: () => () => {} }));
afterEach(() => { cleanup(); delete document.documentElement.dataset.theme; vi.useRealTimers(); vi.unstubAllGlobals(); });
it('preserves the location camera without reporting a new selection when the theme changes', async () => {
  vi.stubGlobal('google', { maps: mock.maps });
  const onChange = vi.fn();
  const before = mock.options.mock.calls.length;
  render(<LocationMap value={{ lat: 17.12345678, lng: 78.12345678 }} onChange={onChange} />);
  await waitFor(() => expect(mock.options.mock.calls.length).toBe(before + 1));
  document.documentElement.dataset.theme = 'dark';
  await waitFor(() => expect(mock.options.mock.calls.length).toBe(before + 2));
  expect(mock.options).toHaveBeenLastCalledWith(expect.objectContaining({ colorScheme: 'DARK', center: { lat: 17.12345678, lng: 78.12345678 }, zoom: 14 }));
  act(() => { mock.listeners.idle(); });
  expect(onChange).not.toHaveBeenCalled();
});
it('does not reselect or reset a high precision profile location on idle or equivalent updates', async () => {
  vi.stubGlobal('google', { maps: mock.maps });
  const onChange = vi.fn();
  const view = render(<LocationMap value={{ lat: 17.12345678, lng: 78.12345678 }} onChange={onChange} />);
  await waitFor(() => expect(mock.listeners.idle).toBeDefined());
  expect(mock.options).toHaveBeenCalledWith(expect.objectContaining({ mapTypeId: 'roadmap', colorScheme: 'LIGHT', renderingType: 'VECTOR', heading: 0, cameraControl: false, headingInteractionEnabled: true, tiltInteractionEnabled: true }));
  vi.useFakeTimers();
  act(() => { mock.listeners.idle(); vi.advanceTimersByTime(400); });
  expect(onChange).not.toHaveBeenCalled();
  view.rerender(<LocationMap value={{ lat: 17.1234568, lng: 78.1234568 }} onChange={onChange} />);
  expect(mock.panTo).not.toHaveBeenCalled();
  expect(mock.setZoom).not.toHaveBeenCalled();
  view.rerender(<LocationMap value={{ lat: 18, lng: 79 }} onChange={onChange} />);
  expect(mock.panTo).toHaveBeenCalledWith({ lat: 18, lng: 79 });
});

it('recenters even when a fresh GPS fix has the same coordinates', async () => {
  vi.stubGlobal('google', { maps: mock.maps });
  const point = { lat: 17, lng: 78 };
  const view = render(<LocationMap value={point} onChange={vi.fn()} locateRequest={0} />);
  await waitFor(() => expect(mock.options).toHaveBeenCalled());
  view.rerender(<LocationMap value={point} onChange={vi.fn()} locateRequest={1} />);
  expect(mock.panTo).toHaveBeenLastCalledWith(point);
  expect(mock.setZoom).toHaveBeenLastCalledWith(18);
});
