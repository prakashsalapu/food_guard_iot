import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { useAuth } from '../auth/store';
import { deliveryApi, keys } from './api';
import type { Point } from '../food/api';
import { bearing, distance } from './navigation';

type GPS = { id?: string; point?: Point; accuracyM?: number; capturedAt?: string; sent?: string; sharedPoint?: Point; sharedAccuracyM?: number; heading?: number; sharing?: boolean; message: string; arrivalReadyAt?: number; permissionDenied?: boolean; uploadFailed?: boolean };
const Context = createContext<GPS>({ message: 'GPS unavailable' });
export const useVolunteerGPS = () => useContext(Context);
export function VolunteerGPSProvider({ children, userId }: { children: ReactNode; userId?: string }) {
  const queryClient = useQueryClient();
  const active = useQuery({ queryKey: [...keys.list({ view: 'active' }), userId], queryFn: () => deliveryApi.list({ view: 'active' }), enabled: !!userId, refetchInterval: 15000, refetchOnWindowFocus: true });
  const forbidden = axios.isAxiosError(active.error) && [401, 403, 404].includes(active.error.response?.status ?? 0);
  const id = userId && !forbidden ? active.data?.data[0]?.id : undefined;
  const [state, setState] = useState<GPS>({ message: 'GPS unavailable' });
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let lastRestart = 0;
    const restart = () => { if (Date.now() - lastRestart > 1000) { lastRestart = Date.now(); setGeneration(value => value + 1); } };
    const resume = () => { if (!document.hidden) restart(); };
    let permission: PermissionStatus | undefined;
    let disposed = false;
    const changed = () => { if (permission?.state === 'granted') setGeneration(value => value + 1); };
    void navigator.permissions?.query({ name: 'geolocation' }).then(value => { if (!disposed) { permission = value; value.addEventListener('change', changed); } }).catch(() => {});
    window.addEventListener('online', restart);  document.addEventListener('visibilitychange', resume); window.addEventListener('focus', resume); window.addEventListener('pageshow', resume);
    return () => { disposed = true; permission?.removeEventListener('change', changed); window.removeEventListener('online', restart);  document.removeEventListener('visibilitychange', resume); window.removeEventListener('focus', resume); window.removeEventListener('pageshow', resume); };
  }, []);
  useEffect(() => {
    setState(old => old.id === id ? { ...old, sharing: false, arrivalReadyAt: undefined, message: 'Reconnecting GPS' } : { id, message: 'Acquiring GPS' });
    if (!id || !userId) return;
    if (!navigator.geolocation) { setState({ id, message: 'GPS unavailable' }); return; }
    let live = true, pending = false, lastAttempt = 0, lastSent = 0, lastFix = 0;
    let headingAnchor: { point: Point; time: number; accuracy: number } | undefined;
    const resumeCapturedAfter = generation > 0 ? Date.now() : 0;
    const controller = new AbortController();
    const watcher = navigator.geolocation.watchPosition(position => {
      if (!live || useAuth.getState().user?.id !== userId) return;
      const age = Date.now() - position.timestamp, c = position.coords;
      if (import.meta.env.DEV) console.debug('[GPS] fix', { ageMs: age, accuracyM: c.accuracy });
      if (position.timestamp < resumeCapturedAfter || !Number.isFinite(position.timestamp) || age > 15000 || age < -5000 || position.timestamp < lastFix || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180 || !Number.isFinite(c.accuracy) || c.accuracy < 0) return;
      lastFix = position.timestamp;
      const point = { lat: c.latitude, lng: c.longitude };
      let movementHeading: number | undefined;
      if (c.accuracy <= 25) {
        const moved = headingAnchor ? distance(headingAnchor.point, point) : 0;
        const seconds = headingAnchor ? (position.timestamp - headingAnchor.time) / 1000 : 0;
        if (headingAnchor && seconds > 0 && seconds <= 20 && moved >= Math.max(8, c.accuracy, headingAnchor.accuracy) && moved / seconds >= 1) movementHeading = bearing(headingAnchor.point, point);
        if (!headingAnchor || moved >= Math.max(8, c.accuracy, headingAnchor.accuracy) || seconds > 20) headingAnchor = { point, time: position.timestamp, accuracy: c.accuracy };
      }
      setState(old => ({ ...old, id, point: { lat: c.latitude, lng: c.longitude }, accuracyM: c.accuracy, capturedAt: new Date(position.timestamp).toISOString(), permissionDenied: false, message: 'Live GPS', heading: c.speed != null && c.speed >= 1 && c.heading != null && Number.isFinite(c.heading) && c.accuracy <= 50 ? c.heading : movementHeading ?? old.heading }));
      if (!navigator.onLine || pending || position.timestamp <= lastSent || Date.now() - lastAttempt < (c.speed != null && c.speed >= 3 ? 2000 : c.speed != null && c.speed < 0.5 ? 5000 : 4000)) return;
      pending = true; lastSent = position.timestamp; lastAttempt = Date.now();
      void deliveryApi.location(id, position, controller.signal).then(saved => { if (live) { if (import.meta.env.DEV) console.debug('[GPS] upload accepted'); queryClient.setQueryData<Awaited<ReturnType<typeof deliveryApi.latest>>>(keys.location(id), previous => previous && Date.parse(previous.capturedAt) > Date.parse(saved.capturedAt) ? previous : { id: saved.id, capturedAt: saved.capturedAt, lat: c.latitude, lng: c.longitude, accuracyM: c.accuracy, stale: false }); setState(old => ({ ...old, arrivalReadyAt: old.arrivalReadyAt ?? Date.now(), sent: saved.capturedAt, sharedPoint: { lat: c.latitude, lng: c.longitude }, sharedAccuracyM: c.accuracy, sharing: true, uploadFailed: false, message: 'Live GPS' })); } }).catch(error => { if (import.meta.env.DEV) console.debug('[GPS] upload failed', { status: axios.isAxiosError(error) ? error.response?.status : undefined, code: axios.isAxiosError(error) ? error.response?.data?.code : undefined }); if (live) { lastSent = 0; setState(old => ({ ...old, sharing: false, uploadFailed: true, message: 'GPS unavailable' })); } }).finally(() => { pending = false; });
    }, error => { if (live) setState(old => ({ ...old, id, sharing: false, permissionDenied: error.code === 1, message: error.code === 1 ? 'Location permission denied. Enable location access in browser settings.' : 'GPS unavailable. Move outdoors and check device location settings.' })); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
    return () => { live = false; controller.abort(); navigator.geolocation.clearWatch(watcher); };
  }, [id, userId, generation, queryClient]);
  return <Context.Provider value={state.id === id && id ? state : { message: 'GPS unavailable' }}>{children}</Context.Provider>;
}
