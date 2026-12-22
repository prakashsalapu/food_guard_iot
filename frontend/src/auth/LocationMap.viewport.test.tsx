import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import LocationMap from './LocationMap';

const mock = vi.hoisted(() => {
  const listeners: Record<string, () => void> = {};
  const panTo = vi.fn();
  const setZoom = vi.fn();
  class Map {
    addListener(name: string, callback: () => void) { listeners[name] = callback; }
    getZoom() { return 14; }
    getCenter() { return { lat: () => 17.12345678, lng: () => 78.12345678 }; }
    panTo = panTo;
    setZoom = setZoom;
  }
  return { listeners, panTo, setZoom, maps: { Map, event: { clearInstanceListeners: vi.fn() } } };
});
vi.mock('../lib/google-maps', () => ({ loadGoogleMaps: () => Promise.resolve(mock.maps), onMapsFailure: () => () => {} }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('does not reselect or reset a high precision profile location on idle or equivalent updates', async () => {
  vi.stubGlobal('google', { maps: mock.maps });
  const onChange = vi.fn();
  const view = render(<LocationMap value={{ lat: 17.12345678, lng: 78.12345678 }} onChange={onChange} />);
  await waitFor(() => expect(mock.listeners.idle).toBeDefined());
  vi.useFakeTimers();
  act(() => { mock.listeners.idle(); vi.advanceTimersByTime(400); });
  expect(onChange).not.toHaveBeenCalled();
  view.rerender(<LocationMap value={{ lat: 17.1234568, lng: 78.1234568 }} onChange={onChange} />);
  expect(mock.panTo).not.toHaveBeenCalled();
  expect(mock.setZoom).not.toHaveBeenCalled();
  view.rerender(<LocationMap value={{ lat: 18, lng: 79 }} onChange={onChange} />);
  expect(mock.panTo).toHaveBeenCalledWith({ lat: 18, lng: 79 });
});
