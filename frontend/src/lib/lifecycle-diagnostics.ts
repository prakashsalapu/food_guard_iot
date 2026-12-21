// Temporary local development diagnostics. Only fixed labels and boolean state
// are recorded; never add URLs, user data, tokens, errors, or event payloads.
type Detail = Record<string, boolean | number | string>;
type Entry = { at: string; tab: string; document: string; event: string; detail?: Detail };
const key = 'foodguard-dev-lifecycle';
const limit = 500;
// Random, non-account labels distinguish concurrent tabs and document loads.
const label = () => Math.random().toString(36).slice(2);
const documentLabel = label();
const tabLabel = (() => {
  if (!import.meta.env.DEV) return '';
  try {
    const previous = sessionStorage.getItem('foodguard-dev-tab');
    if (previous) return previous;
    const next = label();
    sessionStorage.setItem('foodguard-dev-tab', next);
    return next;
  } catch { return 'unavailable'; }
})();

export function lifecycle(event: string, detail?: Detail) {
  if (!import.meta.env.DEV) return;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    const entries = Array.isArray(parsed) ? parsed.slice(-(limit - 1)) : [];
    entries.push({ at: new Date().toISOString(), tab: tabLabel, document: documentLabel, event, ...(detail ? { detail } : {}) });
    localStorage.setItem(key, JSON.stringify(entries));
  } catch { /* Diagnostics must never interfere with the application. */ }
}

export function startLifecycleDiagnostics() {
  if (!import.meta.env.DEV) return;
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const kind = navigation && ['navigate', 'reload', 'back_forward'].includes(navigation.type) ? navigation.type : 'unknown';
  lifecycle('document-start', { navigation: kind, discarded: (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true,
    bootstrapVisible: !!document.querySelector('[data-bootstrap]') });
  if (document.querySelector('[data-bootstrap]')) lifecycle('splash-visible', { reason: 'initial-html-bootstrap' });
  document.addEventListener('visibilitychange', () => lifecycle('visibility', { visible: document.visibilityState === 'visible' }));
  for (const name of ['focus', 'blur', 'online', 'offline'] as const) window.addEventListener(name, () => lifecycle(name));
  for (const name of ['pageshow', 'pagehide'] as const) window.addEventListener(name, event => lifecycle(name, { persisted: event.persisted }));
  navigator.serviceWorker?.addEventListener('controllerchange', () => lifecycle('worker-controller-change'));
  if (import.meta.hot) {
    import.meta.hot.on('vite:ws:disconnect', () => lifecycle('vite-disconnected'));
    import.meta.hot.on('vite:ws:connect', () => lifecycle('vite-connected'));
    import.meta.hot.on('vite:beforeUpdate', () => lifecycle('vite-update'));
    import.meta.hot.on('vite:beforeFullReload', () => lifecycle('vite-full-reload'));
  }
  (window as Window & { foodguardDiagnostics?: { read: () => Entry[] } }).foodguardDiagnostics = {
    read: () => { try { const data: unknown = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(data) ? data : []; } catch { return []; } },
  };
}
