import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { LocateFixed, Navigation, X } from 'lucide-react';
import { Button, Skeleton } from '../components/ui/foundation';
import { localTime, type Point } from '../food/api';
import type { MapProps } from '../food/MapCanvas';
import { Failure } from '../food/shared';
import { InlineSelect } from '../food/InlineSelect';
import { useVolunteerGPS } from './VolunteerGPS';
import { deliveryApi, keys } from './api';
import { advanceOffRoute, routeProgress } from './navigation';
import { RouteEstimate, useRoadRoute, useTrackingClock, isFreshLocation } from '../deliveries/roadRoute';

const MapCanvas = lazy(() => import('../food/MapCanvas'));
export function Tracking({
  id,
  pickup,
  destination,
  allowed,
  routePhase,
  journeyPanel,
  navigationNotice,
  arrived = false,
}: {
  id: string;
  pickup?: Point;
  destination?: Point;
  allowed: boolean;
  pickupAt?: string | null;
  routePhase: 'pickup' | 'dropoff';
  journeyPanel?: ReactNode | ((diagnostics: ReactNode, trackingLive: boolean) => ReactNode);
  navigationNotice?: ReactNode;
  arrived?: boolean;
}) {
  const queryClient = useQueryClient();
  const gps = useVolunteerGPS();
  const state = gps.id === id ? gps : undefined;
  const consent = true;
  const [navigation, setNavigation] = useState(false);
  const [muted, setMuted] = useState(true);
  const [language, setLanguage] = useState<'en-IN' | 'te-IN'>(() => localStorage.getItem('foodguard-navigation-language') === 'te-IN' ? 'te-IN' : 'en-IN');
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const offRoute = useRef({ count: 0, lastFix: '', lastRequest: 0 });
  const lastSpoken = useRef('');
  const routeRecovery = useRef({ fix: '', lastAttempt: 0 });
  const now = useTrackingClock();
  const [recenterRequest, setRecenterRequest] = useState(0);
  const [recenterPoint, setRecenterPoint] = useState<Point>();
  const [locateMessage, setLocateMessage] = useState('');
  const locateVersion = useRef(0);
  const locateWatch = useRef<number | undefined>(undefined);
  const locateTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function stopLocating() {
    if (locateWatch.current !== undefined) navigator.geolocation?.clearWatch(locateWatch.current);
    clearTimeout(locateTimer.current);
    locateWatch.current = undefined; locateTimer.current = undefined;
  }
  useEffect(() => () => { locateVersion.current++; stopLocating(); }, []);
  function recenter() {
    if (!navigator.geolocation?.getCurrentPosition) { setLocateMessage('Location is unavailable.'); return; }
    stopLocating();
    const request = ++locateVersion.current;
    let waiting = false;
    let accuracy: number | undefined;
    setLocateMessage('Finding your current location?');
    const fail = (error: GeolocationPositionError) => {
      if (request !== locateVersion.current) return;
      if (waiting && error.code !== 1) return;
      ++locateVersion.current; stopLocating();
      setLocateMessage(error.code === 1 ? 'Location permission was denied.' : error.code === 3 ? 'Location request timed out.' : 'Location is unavailable.');
    };
    const receive = (position: GeolocationPosition) => {
      if (request !== locateVersion.current) return;
      const { latitude, longitude, accuracy: metres } = position.coords;
      const age = Date.now() - position.timestamp;
      const valid = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && Number.isFinite(metres) && metres >= 0 && Number.isFinite(age) && age >= -5000 && age <= 15000;
      if (valid && metres <= 50) {
        ++locateVersion.current; stopLocating(); setLocateMessage('');
        setRecenterPoint({ lat: latitude, lng: longitude }); setRecenterRequest(value => value + 1);
        return;
      }
      if (valid) accuracy = metres;
      setLocateMessage(valid ? `GPS accuracy about ${Math.round(metres)} metres. Waiting for a more precise location?` : 'Waiting for a fresh GPS location?');
      if (!waiting && navigator.geolocation.watchPosition) {
        waiting = true;
        locateTimer.current = setTimeout(() => {
          if (request !== locateVersion.current) return;
          ++locateVersion.current; stopLocating();
          setLocateMessage(accuracy !== undefined ? `GPS accuracy is about ${Math.round(accuracy)} metres. Enable precise location and try outdoors.` : 'No fresh GPS location was available. Check location settings and try again.');
        }, 20000);
        const watch = navigator.geolocation.watchPosition(receive, fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
        if (request === locateVersion.current) locateWatch.current = watch;
        else navigator.geolocation.clearWatch(watch);
      } else if (!waiting) setLocateMessage('GPS accuracy is too low. Enable precise location and try outdoors.');
    };
    navigator.geolocation.getCurrentPosition(receive, fail, { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
  }
  const route = useRoadRoute(id, !!pickup && !!destination, language, true);
  const [visible, setVisible] = useState(!document.hidden);
  const [online, setOnline] = useState(navigator.onLine);
  const latest = useQuery({
    queryKey: keys.location(id),
    queryFn: () => deliveryApi.latest(id),
    enabled: allowed,
    refetchInterval: 15000,
  });
  const error = latest.error;
  const denied =
    axios.isAxiosError(error) &&
    [401, 403, 404, 409].includes(error.response?.status ?? 0);
  useEffect(() => {
    if (!navigation || !consent || !allowed || !visible || !('wakeLock' in navigator)) return;
    let active = true;
    let lock: WakeLockSentinel | undefined;
    void navigator.wakeLock.request('screen').then(value => {
      if (!active) void value.release();
      else lock = value;
    }).catch(() => {});
    return () => { active = false; if (lock) void lock.release(); };
  }, [navigation, consent, allowed, visible]);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => { const update = () => setOnline(navigator.onLine); window.addEventListener('online', update); window.addEventListener('offline', update); return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); }; }, []);
  const current = allowed && !denied ? (consent ? (state?.point ?? latest.data ?? undefined) : (latest.data ?? undefined)) : undefined;
  const localFix = !!(consent && state?.point);
  const trackingLive = !!(consent && allowed && !denied && visible && online && state?.sharing && state.sent && now - Date.parse(state.sent) <= 15000 && isFreshLocation(state.sent, now) && state.capturedAt && now - Date.parse(state.capturedAt) <= 15000 && isFreshLocation(state.capturedAt, now));
  const currentFresh = localFix && trackingLive;
  useEffect(() => {
    if (trackingLive && state?.accuracyM !== undefined && state.accuracyM <= 50) setLocateMessage(message => message.startsWith('GPS accuracy is about ') ? '' : message);
  }, [trackingLive, state?.accuracyM, state?.capturedAt]);
  const gpsStatus = !trackingLive ? (state?.message && state.message !== 'Live GPS' ? state.message : 'GPS unavailable') : (state?.accuracyM ?? Infinity) > 50 ? 'GPS accuracy low' : 'Live GPS';
  const progress = useMemo(() => currentFresh && state?.point && state.accuracyM !== undefined && state.accuracyM <= 50 && route.data
    ? routeProgress(state.point, route.data.lines[0] ?? [], route.data.steps ?? [], route.data.durationSeconds) : undefined,
  [currentFresh, state?.point, state?.accuracyM, route.data]);
  useEffect(() => {
    if (!trackingLive || (state?.accuracyM ?? Infinity) > 50 || !state?.sent || !route.isError || route.isFetching || routeRecovery.current.fix === state.sent || Date.now() - routeRecovery.current.lastAttempt < 15000) return;
    routeRecovery.current = { fix: state.sent, lastAttempt: Date.now() };
    if (import.meta.env.DEV) console.debug('[GPS] retrying route after fresh uploaded fix');
    void route.refetch();
  }, [navigation, trackingLive, state?.accuracyM, state?.sent, route.isError, route.isFetching, route.refetch]);
  useEffect(() => {
    if (!trackingLive || !state?.sent || !state.sharedPoint || !route.data || offRoute.current.lastFix === state.sent) return;
    const sharedProgress = routeProgress(state.sharedPoint, route.data.lines[0] ?? [], route.data.steps ?? [], route.data.durationSeconds);
    if (!sharedProgress) return;
    offRoute.current.lastFix = state.sent;
    const decision = advanceOffRoute(offRoute.current.count, sharedProgress.offRouteM, state.sharedAccuracyM ?? 50, offRoute.current.lastRequest, route.dataUpdatedAt ?? 0, Date.now());
    offRoute.current.count = decision.reroute && route.isFetching ? 3 : decision.count;
    if (decision.reroute && !route.isFetching) {
      offRoute.current.lastRequest = Date.now();
      void route.refetch();
    }
  }, [navigation, trackingLive, state?.sent, state?.sharedPoint, state?.sharedAccuracyM, route.data, route.isFetching, route.refetch, route.dataUpdatedAt]);
  const guidance = progress && progress.offRouteM <= Math.max(35, (state?.accuracyM ?? 0) * 2) ? progress : undefined;
  useEffect(() => { if (navigation && !guidance && 'speechSynthesis' in window) { window.speechSynthesis.cancel(); lastSpoken.current = ''; } }, [navigation, !!guidance]);
  useEffect(() => {
    if (!navigation || muted || arrived || !guidance?.step?.instruction || !('speechSynthesis' in window)) return;
    const key = `${routePhase}:${guidance.stepIndex}:${guidance.step.instruction}`;
    if (lastSpoken.current === key) return;
    lastSpoken.current = key;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(guidance.step.instruction);
    utterance.lang = language;
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(item => item.lang.toLowerCase() === language.toLowerCase()) ?? voices.find(item => item.lang.toLowerCase().startsWith(language.slice(0, 2).toLowerCase() + '-'));
    if (language === 'te-IN' && !voice) { setVoiceUnavailable(true); return; }
    setVoiceUnavailable(false);
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  }, [navigation, muted, guidance?.step?.instruction, guidance?.stepIndex, routePhase, language, arrived]);
  useEffect(() => { if (arrived && 'speechSynthesis' in window) window.speechSynthesis.cancel(); }, [arrived]);
  useEffect(() => { if (!allowed) setNavigation(false); }, [allowed]);
  useEffect(() => { if (!navigation && 'speechSynthesis' in window) window.speechSynthesis.cancel(); }, [navigation]);
  const pickupLat = pickup?.lat, pickupLng = pickup?.lng;
  const destinationLat = destination?.lat, destinationLng = destination?.lng;
  const currentLat = current?.lat, currentLng = current?.lng;
  const markerHeading = localFix && currentFresh ? state?.heading : undefined;
  const markers = useMemo<NonNullable<MapProps['markers']>>(() => [
    ...(pickupLat !== undefined && pickupLng !== undefined ? [{ point: { lat: pickupLat, lng: pickupLng }, kind: 'pickup' as const, label: 'Pickup', color: '#047857' }] : []),
    ...(destinationLat !== undefined && destinationLng !== undefined ? [{ point: { lat: destinationLat, lng: destinationLng }, kind: 'dropoff' as const, label: 'Destination', color: '#2563a1' }] : []),
    ...(currentLat !== undefined && currentLng !== undefined ? [{ point: { lat: currentLat, lng: currentLng }, kind: 'volunteer' as const, stale: !currentFresh || (state?.accuracyM ?? Infinity) > 50, heading: markerHeading, speed: state?.speed, label: `${localFix ? 'Your location' : 'Volunteer location'} - ${currentFresh && (state?.accuracyM ?? Infinity) <= 50 ? 'Live GPS' : currentFresh ? 'GPS accuracy low' : 'Stale GPS'}`, color: '#a9431f' }] : []),
  ], [pickupLat, pickupLng, destinationLat, destinationLng, currentLat, currentLng, currentFresh, localFix, markerHeading, state?.accuracyM, state?.speed]);
  const visibleRoute = useMemo(() => progress && progress.offRouteM <= Math.max(45, (state?.accuracyM ?? 0) * 2) ? [progress.remainingLine] : route.data?.lines, [progress, state?.accuracyM, route.data?.lines]);
  const sent =
    allowed && !denied ? (state?.sent ?? latest.data?.capturedAt) : undefined;
  const stale =
    sent &&
    ((sent === latest.data?.capturedAt && latest.data.stale) ||
      !isFreshLocation(sent, now));
  return (
    <section className={`rider-map${navigation ? ' rider-map--navigation' : ''}`} id="rider-map" aria-label="Delivery map and GPS status">
      <div className="rider-map-main"><div className="rider-map-canvas">
      {!!markers.length && (
        <Suspense fallback={<Skeleton label="Loading delivery map" />}>
          <MapCanvas markers={markers} routeLines={visibleRoute} viewportKey={[id, routePhase, pickup?.lat, pickup?.lng, destination?.lat, destination?.lng].join(':')} recenterRequest={recenterRequest} recenterPoint={recenterPoint} follow={navigation} />
        </Suspense>
      )}
      {navigation && <div className="rider-navigation-banner" role="status">{arrived ? <strong>You've arrived at the orphanage</strong> : <><strong>{guidance?.stepDistance !== undefined ? `${Math.round(guidance.stepDistance)} m` : 'Guidance unavailable'}</strong><span>{guidance?.step?.instruction || 'Turn guidance unavailable'}</span></>}</div>}
      {navigation && <div className="rider-navigation-info">{guidance ? <><strong>{Math.ceil(guidance.seconds / 60)} min</strong><span>{guidance.remainingM < 1000 ? `${Math.round(guidance.remainingM)} m` : `${(guidance.remainingM / 1000).toFixed(1)} km`} remaining</span><span>Estimated arrival {new Date(now + guidance.seconds * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span></> : null}{arrived && <span>You've arrived at the orphanage</span>}</div>}
      <div className="rider-sharing-indicator" role="status">{locateMessage || gpsStatus}</div>

      {!markers.length && <p role="status">Delivery locations are unavailable.</p>}
      <div className="rider-map-controls">{navigation && <Button variant="secondary" aria-label="Exit navigation" onClick={() => setNavigation(false)}><X size={20} /></Button>}{navigation && 'speechSynthesis' in window && <Button variant="secondary" aria-label={muted ? 'Enable voice guidance' : 'Mute voice guidance'} onClick={() => { setMuted(value => !value); lastSpoken.current = ''; if (!muted) window.speechSynthesis.cancel(); }}>{muted ? 'Voice off' : 'Voice on'}</Button>}{!!markers.length && <Button variant="secondary" className="rider-recenter" aria-label="Recenter map" title="Recenter map" onClick={recenter}><LocateFixed size={20} /></Button>}</div>
      </div>
      <div className="rider-navigation-actions"><div>{progress ? <><strong>{progress.remainingM < 1000 ? `${Math.round(progress.remainingM)} m` : `${(progress.remainingM / 1000).toFixed(1)} km`} remaining</strong><span> ? {Math.ceil(progress.seconds / 60)} min ? ETA {new Date(now + progress.seconds * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span></> : null}{navigationNotice}</div><div className="rider-navigation-controls"><div className="rider-navigation-language"><InlineSelect label="Navigation language" value={language} required={false} options={[{ value: 'en-IN', label: 'English' }, { value: 'te-IN', label: 'Telugu' }]} onChange={selected => { const value = selected as 'en-IN' | 'te-IN'; localStorage.setItem('foodguard-navigation-language', value); void queryClient.invalidateQueries({ queryKey: ['private', 'delivery-road-route', id], refetchType: 'none' }); lastSpoken.current = ''; if ('speechSynthesis' in window) window.speechSynthesis.cancel(); setLanguage(value); setVoiceUnavailable(false); }} /></div>{allowed && <Button className="rider-navigate-button" aria-label={navigation ? 'Exit navigation' : 'Start navigation'} onClick={() => setNavigation(value => !value)}><Navigation size={19} aria-hidden="true" />{navigation ? 'Exit navigation' : 'Navigate'}</Button>}
</div></div>{voiceUnavailable && <p role="status">Telugu voice is unavailable on this device; written guidance remains available.</p>}</div>
      {(() => { const diagnostics = <div className="rider-tracking-details">
      {route.data && <RouteEstimate route={route.data} liveAllowed={trackingLive} />}
      {route.isError && <p role="status">Road route unavailable. Pickup and destination markers remain available.</p>}
      {!route.data && !route.isError && <p role="status">{route.isFetching ? 'Loading road route...' : 'Road route unavailable or waiting for a fresh shared location.'}</p>}
      {!route.data?.steps?.length && <p>Turn guidance is unavailable for this route.</p>}
      <p role="status">{gpsStatus}</p>
      {consent && state?.accuracyM !== undefined && Number.isFinite(state.accuracyM) && <p>Current GPS accuracy approximately {Math.round(state.accuracyM)} metres.</p>}
      {!consent && latest.data && <p>Last shared GPS accuracy approximately {Math.round(latest.data.accuracyM)} metres.</p>}
      {((consent && state?.accuracyM !== undefined && state.accuracyM > 100) || (!consent && latest.data && latest.data.accuracyM > 100)) && <p role="status">GPS accuracy is low; the location may be imprecise.</p>}
      {sent && (
        <p>
          Last location update <time dateTime={sent}>{localTime(sent)}</time>
          {stale ? ' · Stale' : ''}
        </p>
      )}
      {latest.isError && !denied && (
        <Failure error={latest.error} retry={latest.refetch} />
      )}
      </div>; return typeof journeyPanel === 'function' ? journeyPanel(diagnostics, trackingLive) : <>{journeyPanel}{diagnostics}</>; })()}
    </section>
  );
}
