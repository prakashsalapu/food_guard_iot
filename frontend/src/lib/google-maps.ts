/// <reference types="google.maps" />
let loading: Promise<typeof google.maps> | undefined;
let authFailed = false;
const listeners = new Set<() => void>();
export function onMapsFailure(listener: () => void) {
  listeners.add(listener);
  if (authFailed) listener();
  return () => { listeners.delete(listener); };
}
export function loadGoogleMaps(): Promise<typeof google.maps> {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
  if (!key) return Promise.reject(new Error('Google Maps is not configured.'));
  if (authFailed) return Promise.reject(new Error('Google Maps authentication failed.'));
  if (loading) return loading;
  if (typeof window.google !== 'undefined' && typeof window.google.maps !== 'undefined') return Promise.resolve(window.google.maps);
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => { script.remove(); reject(new Error('Google Maps took too long to load.')); }, 15000);
    const global = window as typeof window & { foodguardMapsReady?: () => void; gm_authFailure?: () => void };
    global.gm_authFailure = () => { authFailed = true; listeners.forEach(listener => listener()); window.clearTimeout(timer); reject(new Error('Google Maps authentication failed.')); };
    global.foodguardMapsReady = () => { window.clearTimeout(timer); delete global.foodguardMapsReady; resolve(window.google.maps); };
    script.onerror = () => { window.clearTimeout(timer); script.remove(); reject(new Error('Google Maps could not load.')); };
    const query = new URLSearchParams({ key, v: 'weekly', loading: 'async', callback: 'foodguardMapsReady' });
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    script.async = true;
    document.head.appendChild(script);
  });
  loading.catch(() => { loading = undefined; });
  return loading;
}

// Vector tilt is limited at low zoom levels. Wait for a usable camera and zoom.
export function applyVectorTiltWhenReady(map: google.maps.Map): void {
  let applied = false;
  let tilesLoaded = false;
  const apply = () => {
    if (tilesLoaded && !applied && map.getRenderingType() === 'VECTOR' && (map.getZoom() ?? 0) >= 16) {
      applied = true;
      map.moveCamera({ tilt: 45 });
    }
  };
  map.addListener('renderingtype_changed', apply);
  map.addListener('zoom_changed', apply);
  map.addListener('tilesloaded', () => { tilesLoaded = true; apply(); });
}
