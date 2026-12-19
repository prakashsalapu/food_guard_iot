import { successToastVisible, useSuccessToast } from '../components/ui/feedback';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, BellOff, CheckCheck, X, RefreshCw, PackageCheck, MapPin, Truck, CircleCheck, TriangleAlert, CircleX, Radio, Leaf, Info, ChevronRight } from 'lucide-react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { accountClient, apiError, refreshSession, sessionReplaced } from '../auth/api';
import { useAuth } from '../auth/store';
import { enablePush, listenPush, pushConfigured } from '../pwa/push';
import { soundForNotification } from '../pwa/notification-sound';

export const notificationSchema = z.object({ id: z.string(), eventId: z.string().optional(), kind: z.string(), resourceId: z.string(), createdAt: z.string(), readAt: z.string().nullable(), availability: z.string().nullish() });
const inbox = z.object({ data: z.object({ items: z.array(notificationSchema), unread: z.number(), nextCursor: z.string().nullable().default(null) }) });
type Item = z.infer<typeof notificationSchema>;
const notificationStyles: Record<string, { title: string; description: string; tone: string; icon: typeof Bell }> = {
  donation_available: { title: 'Food available nearby', description: 'A donation is available to view.', tone: 'teal', icon: Leaf },
  donation_reserved: { title: 'Food reserved', description: 'A donation has been reserved.', tone: 'green', icon: PackageCheck },
  delivery_available: { title: 'Delivery task available', description: 'A delivery task is available to view.', tone: 'blue', icon: MapPin },
  delivery_claimed: { title: 'Volunteer assigned', description: 'A volunteer has claimed the delivery.', tone: 'blue', icon: Truck },
  pickup: { title: 'Food picked up', description: 'The pickup has been recorded.', tone: 'green', icon: PackageCheck },
  receipt: { title: 'Delivery completed', description: 'The delivery receipt has been recorded.', tone: 'green', icon: CircleCheck },
  reject: { title: 'Delivery rejected', description: 'A delivery was rejected.', tone: 'red', icon: CircleX },
  'device-status': { title: 'Device assignment updated', description: 'The delivery device assignment changed.', tone: 'purple', icon: Radio },
  'alert-resolved': { title: 'Alert reviewed', description: 'A delivery alert has been reviewed.', tone: 'green', icon: CircleCheck },
  'delivery-updated': { title: 'Delivery activity', description: 'Open the delivery to view its details.', tone: 'blue', icon: Truck },
};
function presentation(kind: string) {
  const normalized = kind.toLowerCase();
  const known = notificationStyles[normalized];
  if (known) return known;
  const title = kind.replace(/[_-]+/g, ' ').trim();
  const tone = /critical|reject|cancel/.test(normalized) ? 'red' : /hold|warning|alert|pending/.test(normalized) ? 'orange' : /device|monitor/.test(normalized) ? 'purple' : 'grey';
  return { title: title ? title[0].toUpperCase() + title.slice(1).toLowerCase() : 'Notification', description: 'Open to view details.', tone, icon: tone === 'red' ? CircleX : tone === 'orange' ? TriangleAlert : tone === 'purple' ? Radio : Info };
}
function notificationAge(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  const days = Math.floor(seconds / 86400);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
function notificationDay(value: string): 'Today' | 'Yesterday' | 'Earlier' {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Earlier';
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime();
  return date.getTime() >= start ? 'Today' : date.getTime() >= yesterday ? 'Yesterday' : 'Earlier';
}
export function notificationPath(item: Item, role: string) {
  if (role === 'ADMIN') {
    if (item.kind === 'DONATION_RESERVED' || item.kind === 'DONATION_AVAILABLE') return `/admin/donations/${item.resourceId}`;
    return `/admin/deliveries/${item.resourceId}`;
  }
  if (item.kind === 'DONATION_AVAILABLE') return `/orphanage/donations/${item.resourceId}`;
  if (item.kind === 'DELIVERY_AVAILABLE') return `/volunteer/tasks?taskId=${encodeURIComponent(item.resourceId)}`;
  if (item.kind === 'DONATION_RESERVED') return role === 'DONOR' ? `/donor/donations/${item.resourceId}` : `/orphanage/donations/${item.resourceId}`;
  return role === 'DONOR' ? `/donor/deliveries/${item.resourceId}` : role === 'ORPHANAGE' ? `/orphanage/deliveries/${item.resourceId}` : `/volunteer/delivery?id=${encodeURIComponent(item.resourceId)}`;
}
export function NotificationGroups({ items, onOpen }: { items: Item[]; onOpen: (item: Item) => void }) {
  return <>{(['Today', 'Yesterday', 'Earlier'] as const).map(day => {
    const group = items.filter(item => notificationDay(item.createdAt) === day);
    if (!group.length) return null;
    return <section className="fg-notification-group" key={day} aria-label={day}><h3>{day}</h3>{group.map(item => {
      const base = presentation(item.kind);
      const { title, description, tone, icon: Icon } = item.availability === 'ALREADY_RESERVED' ? { ...base, title: 'Donation Already Reserved' } : item.availability === 'ALREADY_ASSIGNED' ? { ...base, title: 'Delivery Already Assigned' } : base;
      return <button type="button" key={item.id} className={`fg-notification-row ${item.readAt ? '' : 'unread'}`} onClick={() => onOpen(item)}>
        <span className={`fg-notification-row-icon is-${tone}`}><Icon size={18} aria-hidden="true" /></span>
        <span className="fg-notification-row-copy"><strong>{title}</strong><span>{description}</span><time dateTime={item.createdAt}>{notificationAge(item.createdAt)}</time></span>
        {!item.readAt && <span className="fg-notification-dot" aria-label="Unread" />}
      </button>;
    })}</section>;
  })}</>;
}
const workflowQueries = new Set(['notifications', 'admin-notifications', 'admin-overview', 'admin', 'food', 'volunteer', 'donor', 'orphanage', 'profile', 'profile-donations', 'volunteer-pair', 'device-registry', 'delivery-road-route']);
export function Notifications() {
  const user = useAuth(s => s.user);
  const userId = useAuth(s => s.user?.id);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [toast, setToast] = useState('');
  const successMessage = useSuccessToast(state => state.message);
  useEffect(() => { if (successMessage) setToast(''); }, [successMessage]);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const location = useLocation();
  const toastTimer = useRef<number | undefined>(undefined);
  const known = useRef<{ userId: string; ids: Set<string> } | null>(null);
  const socketAuthRetries = useRef(0);
  const liveEvents = useRef(new Set<string>());
  useEffect(() => { liveEvents.current.clear(); }, [userId]);
  useEffect(() => { socketAuthRetries.current = 0; }, [userId]);
  useEffect(() => {
    if (!userId || !pushConfigured) return;
    const listeningSince = Date.now();
    let stopped = false;
    let unsubscribe = () => {};
    const refresh = () => { void cache.invalidateQueries({ predicate: q => q.queryKey[0] === 'private' && workflowQueries.has(String(q.queryKey[1]).toLowerCase()) }); };
    const sync = () => { if ('Notification' in window && Notification.permission === 'granted') void enablePush(false).catch(() => {}); };
    sync();
    void listenPush(payload => {
      if (stopped || useAuth.getState().user?.id !== userId) return;
      refresh();
      void soundForNotification(payload.data, userId, listeningSince, () => !stopped && useAuth.getState().user?.id === userId);
    }).then(stop => { if (stopped) stop(); else unsubscribe = stop; }).catch(() => {});
    window.addEventListener('focus', sync);
    return () => { stopped = true; unsubscribe(); window.removeEventListener('focus', sync); };
  }, [userId, cache]);
  useEffect(() => { setOpen(false); }, [location.key, userId]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    const focusOutside = (event: FocusEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    document.addEventListener('focusin', focusOutside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('focusin', focusOutside);
    };
  }, [open]);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const showToast = useCallback((message: string) => {
    if (message === 'New FoodGuard update' && successToastVisible()) return;
    if (message !== 'New FoodGuard update') useSuccessToast.getState().dismiss();
    window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(''), 4500);
  }, []);
  const q = useInfiniteQuery({ queryKey: ['private', 'notifications'], initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => inbox.parse((await accountClient.get('/notifications', { params: { cursor: pageParam } })).data).data,
    getNextPageParam: page => page.nextCursor ?? undefined, enabled: !!user, refetchInterval: 30000 });
  const items = [...new Map(q.data?.pages.flatMap(page => page.items).map(item => [item.id, item]) ?? []).values()];
  const firstPage = q.data?.pages[0];
  useEffect(() => {
    if (!userId || !q.data) return;
    const previous = known.current;
    if (previous?.userId === userId && q.data.pages[0].items.some(item => !previous.ids.has(item.id) && (!item.eventId || !liveEvents.current.has(item.eventId)))) {
      // REST inbox polling must also recover discovery when live transport is down.
      void cache.invalidateQueries({ predicate: query => query.queryKey[0] === 'private' && query.queryKey[1] !== 'notifications' && workflowQueries.has(String(query.queryKey[1]).toLowerCase()) });
    }
    if (previous?.userId === userId && q.data.pages[0].items.some(item => !item.readAt && !previous.ids.has(item.id)))
      showToast('New FoodGuard update');
    // Reconcile the durable inbox after live events, reconnects and fallback
    // polling. Repeated socket events and read-state changes cannot repeat toasts.
    const ids = previous?.userId === userId ? previous.ids : new Set<string>();
    for (const item of q.data.pages[0].items) ids.add(item.id);
    known.current = { userId, ids };
  }, [q.data, userId, showToast, cache]);
  const mark = useMutation({ onError: (error) => showToast(apiError(error).message), mutationFn: (id: string) => accountClient.patch(`/notifications/${id}`, { read: true }), onSuccess: async (_response, id) => {
    await cache.cancelQueries({ queryKey: ['private', 'notifications'] });
    cache.setQueryData<InfiniteData<z.infer<typeof inbox>['data']>>(['private', 'notifications'], old => old && ({ ...old, pages: old.pages.map(page => ({ ...page, items: page.items.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item) })) }));
    await cache.invalidateQueries({ queryKey: ['private', 'notifications'] });
  } });
  const all = useMutation({ onError: (error) => showToast(apiError(error).message), mutationFn: () => accountClient.post('/notifications/read-all'), onSuccess: async () => {
    await cache.cancelQueries({ queryKey: ['private', 'notifications'] });
    cache.setQueryData<InfiniteData<z.infer<typeof inbox>['data']>>(['private', 'notifications'], old => old && ({ ...old, pages: old.pages.map(page => ({ ...page, unread: 0, items: page.items.map(item => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })) })) }));
    await cache.invalidateQueries({ queryKey: ['private', 'notifications'] });
  } });
  useEffect(() => {
    // Production builds supply the API rewrite's backend origin for sockets.
    if (!userId) return;
    const socketOrigin = import.meta.env.VITE_SOCKET_URL || new URL(
      accountClient.defaults.baseURL!, window.location.origin,
    ).origin;
    let connectedToken = useAuth.getState().accessToken;
    let attemptedToken = connectedToken;
    const socket = io(socketOrigin, { path: '/api/socket.io', auth: (callback) => { attemptedToken = useAuth.getState().accessToken; callback({ accessToken: attemptedToken }); },
      transports: !import.meta.env.DEV && !import.meta.env.VITE_SOCKET_URL ? ['polling'] : ['polling', 'websocket'] });
    let connectedAt = Date.now();
    let refreshing: Promise<void> | undefined;
    let refreshAgain = false;
    let recoverAll = false;
    const changedDeliveries = new Set<string>();
    const refresh = (deliveryId?: string) => {
      if (deliveryId) changedDeliveries.add(deliveryId);
      else recoverAll = true;
      refreshAgain = true;
      if (refreshing) return;
      refreshing = (async () => {
        while (refreshAgain && !disposed) {
          refreshAgain = false;
          const recovery = recoverAll;
          const ids = new Set(changedDeliveries);
          recoverAll = false;
          changedDeliveries.clear();
          await cache.invalidateQueries({ predicate: query => {
            const key = query.queryKey;
            if (key[0] !== 'private' || !workflowQueries.has(String(key[1]).toLowerCase())) return false;
            if (recovery) return true;
            // Delivery transitions refresh lists, totals and this
            // delivery's details. Other delivery details and maps stay cached.
            if (key[1] === 'volunteer') return key[2] === 'list' || key[2] === 'summary' || key.some(part => ids.has(String(part)));
            return ['notifications', 'admin-notifications', 'admin-overview', 'admin', 'food', 'profile', 'profile-donations', 'donor', 'orphanage'].includes(String(key[1]).toLowerCase());
          } }, { cancelRefetch: false });
        }
      })().finally(() => { refreshing = undefined; if (refreshAgain && !disposed) refresh(); });
    };
    const deliveryEvent = (event?: { eventId?: string; deliveryId?: string }) => {
      if (event?.eventId) {
        if (liveEvents.current.has(event.eventId)) return;
        if (liveEvents.current.size >= 1000) liveEvents.current.clear();
        liveEvents.current.add(event.eventId);
      }
      refresh(event?.deliveryId);
    };
    const sound = (event: unknown) => void soundForNotification(event, userId, connectedAt, () => !disposed && useAuth.getState().user?.id === userId);
    socket.on('connect', () => { connectedToken = attemptedToken; connectedAt = Date.now(); socketAuthRetries.current = 0; refresh(); });
    socket.on('notification-created', event => { deliveryEvent(event); sound(event); });
    socket.on('availability-changed', () => refresh());
    socket.on('session-replaced', () => sessionReplaced(connectedToken));
    socket.on('donation-updated', event => { deliveryEvent(event); sound(event); });
    // Socket.IO does not automatically reconnect after middleware rejection or
    // an explicit server disconnect (for example after access-token expiry).
    let retry: number | undefined;
    let disposed = false;
    const authenticateAgain = () => {
      window.clearTimeout(retry);
      if (disposed || socketAuthRetries.current >= 3) return;
      const delay = 1000 * 2 ** socketAuthRetries.current;
      socketAuthRetries.current += 1;
      retry = window.setTimeout(() => {
        // HTTP may already have rotated the session while the server was
        // disconnecting the old socket. Reuse that token before rotating again.
        const currentToken = useAuth.getState().accessToken;
        const authenticate = currentToken && currentToken !== connectedToken ? Promise.resolve() : refreshSession();
        void authenticate.then(() => { if (!disposed) socket.connect(); })
          .catch(() => { if (!disposed && useAuth.getState().user?.id === userId) authenticateAgain(); });
      }, delay);
    };
    socket.on('connect_error', error => { if (error.message === 'UNAUTHENTICATED') authenticateAgain(); });
    socket.on('disconnect', reason => { if (reason === 'io server disconnect') authenticateAgain(); });
    socket.onAny((eventName, event) => {
      if (eventName !== 'location-updated' && eventName !== 'notification-created' && event?.deliveryId) { deliveryEvent(event); sound(event); }
    });
    socket.on('location-updated', (event: { deliveryId?: string }) => {
      if (!event?.deliveryId) return;
      // GPS changes only the point and route. Reloading every dashboard query on
      // each fix needlessly competes with delivery commands for database slots.
      void cache.invalidateQueries({ queryKey: ['private', 'volunteer', 'location', event.deliveryId] });
      const routeKey = ['private', 'delivery-road-route', event.deliveryId];
      if (Date.now() - (cache.getQueryState(routeKey)?.dataUpdatedAt ?? 0) >= 15000)
        void cache.invalidateQueries({ queryKey: routeKey });
    });
    const recover = () => refresh();
    window.addEventListener('focus', recover);
    return () => { disposed = true; window.clearTimeout(retry); window.removeEventListener('focus', recover); socket.disconnect(); };
  }, [userId, cache, showToast]);
  if (!user) return null;
  const unread = firstPage?.unread ?? 0;
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return (
    <div className="fg-notifications" ref={root}>
      <button ref={trigger} type="button" className="fg-icon-button fg-notification-trigger"
        aria-label={`Notifications, ${unread} unread`} aria-expanded={open}
        aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}>
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <section id={panelId} className="fg-notification-menu" aria-label="Notifications">
          <div className="fg-notification-head">
            <div className="fg-notification-heading"><h2>Notifications</h2>{unread > 0 && <span className="fg-notification-count">{unread} new</span>}</div>
            <button type="button" className="fg-notification-close" aria-label="Close notifications" onClick={close}><X size={18} /></button>
          </div>
          <div className="fg-notification-toolbar">
            <span>{unread ? `${unread} unread` : 'All caught up'}</span>
            <button type="button" disabled={!unread || all.isPending || mark.isPending} onClick={() => all.mutate()}><CheckCheck size={16} /> {all.isPending ? 'Updating…' : 'Mark all read'}</button>
          </div>
          <div className="fg-notification-list" aria-busy={q.isPending}>
            {q.isError && <div className="fg-notification-empty"><p role="alert">{apiError(q.error).message}</p><button type="button" onClick={() => void q.refetch()}><RefreshCw size={15} /> Retry</button></div>}
            {q.isPending && <div className="fg-notification-empty" role="status">Loading notifications…</div>}
            {!q.isPending && !q.isError && items.length === 0 && <div className="fg-notification-empty"><span className="fg-notification-empty-icon"><BellOff size={25} /></span><strong>No notifications yet</strong></div>}
            <NotificationGroups items={items} onOpen={item => { if (!item.readAt) mark.mutate(item.id); setOpen(false); navigate(notificationPath(item, user.role)); }} />
            {q.hasNextPage && <button className="fg-notification-load-more" type="button" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading older notifications…' : 'Load older notifications'}</button>}
          </div>
          {user.role === 'ADMIN' && <button type="button" className="fg-notification-view-all" onClick={() => { setOpen(false); navigate('/admin/notifications'); }}>View all notifications <ChevronRight size={16} aria-hidden="true" /></button>}
        </section>
      )}
      {toast && !successMessage && <div className="fg-notification-toast"><span role="status">{toast}</span><button type="button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16} /></button></div>}
    </div>
  );
}
