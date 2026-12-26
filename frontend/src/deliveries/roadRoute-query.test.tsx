import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError, AxiosHeaders } from 'axios';
import type { ReactNode } from 'react';
import { useRoadRoute } from './roadRoute';

const api = vi.hoisted(() => ({ detail: vi.fn(), latest: vi.fn(), route: vi.fn() }));
vi.mock('../auth/api', () => ({ accountClient: { get: api.route } }));
vi.mock('../volunteer/api', () => ({ deliveryApi: { detail: api.detail, latest: api.latest }, keys: {
  detail: (id: string) => ['private', 'volunteer', 'detail', id],
  location: (id: string) => ['private', 'volunteer', 'location', id],
} }));

const job = { status: 'ASSIGNED', progressStatus: 'HEADING_TO_PICKUP', pickupLat: 12, pickupLng: 77, dropoffLat: 13, dropoffLng: 78 };
const location = (capturedAt: string, stale = false) => ({ lat: 12, lng: 77, capturedAt, stale });
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, ...renderHook(() => useRoadRoute('delivery', true), { wrapper }) };
}
function failure(status: number, code: string) {
  return new AxiosError('Request failed', undefined, undefined, undefined, { status, statusText: '', headers: new AxiosHeaders(), config: { headers: new AxiosHeaders() }, data: { code } });
}
beforeEach(() => {
  api.detail.mockResolvedValue(job);
  api.latest.mockResolvedValue(null);
  api.route.mockResolvedValue({ data: { data: { distanceM: 100, durationSeconds: 60, lines: [], source: 'volunteer', destination: 'pickup' } } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('waits for a fresh shared location before requesting a pickup route', async () => {
  const warnings = vi.spyOn(console, 'error');
  const { client, result } = setup();
  await waitFor(() => expect(api.latest).toHaveBeenCalledOnce());
  expect(api.route).not.toHaveBeenCalled();
  act(() => client.setQueryData(['private', 'volunteer', 'location', 'delivery'], location(new Date().toISOString(), true)));
  expect(api.route).not.toHaveBeenCalled();
  act(() => client.setQueryData(['private', 'volunteer', 'location', 'delivery'], location(new Date().toISOString())));
  await waitFor(() => expect(result.current.data?.destination).toBe('pickup'));
  expect(api.route).toHaveBeenCalledOnce();
  expect(warnings).not.toHaveBeenCalled();
  warnings.mockRestore();
});

it('pauses after a location race and resumes only when a new fix arrives', async () => {
  const now = Date.now();
  api.latest.mockResolvedValue(location(new Date(now - 1000).toISOString()));
  api.route.mockRejectedValueOnce(failure(409, 'LOCATION_UNAVAILABLE'));
  const { client, result } = setup();
  await waitFor(() => expect(api.route).toHaveBeenCalledOnce());
  await waitFor(() => expect(result.current.isFetching).toBe(false));
  expect(result.current.isError).toBe(false);
  await act(async () => { await client.invalidateQueries({ queryKey: ['private', 'delivery-road-route', 'delivery'] }); });
  expect(api.route).toHaveBeenCalledOnce();
  act(() => client.setQueryData(['private', 'volunteer', 'location', 'delivery'], location(new Date(now).toISOString())));
  await waitFor(() => expect(api.route).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.data?.distanceM).toBe(100));
});

it('requires fresh GPS for an in-transit route and preserves routing errors', async () => {
  api.detail.mockResolvedValue({ ...job, status: 'IN_TRANSIT', progressStatus: 'IN_TRANSIT' });
  api.latest.mockResolvedValue(location(new Date().toISOString()));
  api.route.mockRejectedValue(failure(503, 'UNAVAILABLE'));
  const { result } = setup();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(api.route).toHaveBeenCalledOnce();
  expect(api.latest).toHaveBeenCalledOnce();
});

it('does not request a route when precise coordinates are unavailable', async () => {
  api.detail.mockResolvedValue({ ...job, pickupLat: undefined });
  const { result } = setup();
  await waitFor(() => expect(api.detail).toHaveBeenCalledOnce());
  await waitFor(() => expect(result.current.isFetching).toBe(false));
  expect(api.route).not.toHaveBeenCalled();
  expect(api.latest).not.toHaveBeenCalled();
});

it('does not request a route or location for a completed delivery', async () => {
  api.detail.mockResolvedValue({ ...job, status: 'DELIVERED' });
  const { result } = setup();
  await waitFor(() => expect(api.detail).toHaveBeenCalledOnce());
  await waitFor(() => expect(result.current.isFetching).toBe(false));
  expect(api.latest).not.toHaveBeenCalled();
  expect(api.route).not.toHaveBeenCalled();
});

it('cancels an obsolete destination request and ignores its late response', async () => {
  api.latest.mockResolvedValue(location(new Date().toISOString()));
  let finish!: (value: unknown) => void;
  api.route.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { client, result } = setup();
  await waitFor(() => expect(api.route).toHaveBeenCalledTimes(1));
  const signal = api.route.mock.calls[0]![1].signal as AbortSignal;
  act(() => client.setQueryData(['private', 'volunteer', 'detail', 'delivery'], { ...job, pickupLat: 12.5 }));
  await waitFor(() => expect(api.route).toHaveBeenCalledTimes(2));
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ data: { data: { distanceM: 999, durationSeconds: 60, lines: [], source: 'volunteer', destination: 'pickup' } } }));
  await waitFor(() => expect(result.current.data?.distanceM).toBe(100));
});

it('rejects a response for the wrong delivery phase', async () => {
  api.latest.mockResolvedValue(location(new Date().toISOString()));
  api.route.mockResolvedValue({ data: { data: { distanceM: 100, durationSeconds: 60, lines: [], source: 'volunteer', destination: 'dropoff' } } });
  const { result } = setup();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
});

it('keeps the last successful road geometry and metrics during a temporary quota failure', async () => {
  api.latest.mockResolvedValue(location(new Date().toISOString()));
  const { client, result } = setup();
  await waitFor(() => expect(result.current.data?.distanceM).toBe(100));
  const previous = result.current.data;
  api.route.mockRejectedValue(failure(429, 'RATE_LIMITED'));
  await act(async () => { await client.invalidateQueries({ queryKey: ['private', 'delivery-road-route', 'delivery'] }); });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toEqual(previous);
});
it('accepts a shared server route within its one-minute cache window', async () => {
  api.latest.mockResolvedValue(location(new Date().toISOString()));
  api.route.mockResolvedValue({ data: { data: { distanceM: 100, durationSeconds: 60, lines: [], source: 'volunteer', destination: 'pickup', locationCapturedAt: new Date(Date.now() - 30000).toISOString() } } });
  const { result } = setup();
  await waitFor(() => expect(result.current.data?.distanceM).toBe(100));
  expect(result.current.isError).toBe(false);
});
it('immediately hides retained geometry after authorization is denied', async () => {
  api.latest.mockResolvedValue(location(new Date().toISOString()));
  const { client, result } = setup();
  await waitFor(() => expect(result.current.data?.distanceM).toBe(100));
  api.route.mockRejectedValue(failure(403, 'FORBIDDEN'));
  await act(async () => { await client.invalidateQueries({ queryKey: ['private', 'delivery-road-route', 'delivery'] }); });
  await waitFor(() => expect(result.current.data).toBeUndefined());
});
