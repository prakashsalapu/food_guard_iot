import { successToastVisible, useSuccessToast } from '../components/ui/feedback';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, BellOff, CheckCheck, X, RefreshCw } from 'lucide-react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { accountClient, apiError, refreshSession } from '../auth/api';
import { useAuth } from '../auth/store';
import { enablePush, listenPush, pushConfigured } from '../pwa/push';
import { localTime } from '../food/api';

const notification = z.object({ id: z.string(), eventId: z.string().optional(), kind: z.string(), resourceId: z.string(), createdAt: z.string(), readAt: z.string().nullable() });
const inbox = z.object({ data: z.object({ items: z.array(notification), unread: z.number(), nextCursor: z.string().nullable().default(null) }) });
type Item = z.infer<typeof notification>;
const title = (kind: string) => (({ DONATION_AVAILABLE: 'Food available nearby', DONATION_RESERVED: 'Food reserved', DELIVERY_AVAILABLE: 'Delivery task nearby', 'delivery-updated': 'Delivery updated', delivery_claimed: 'Volunteer assigned', pickup: 'Food picked up', receipt: 'Delivery completed', reject: 'Delivery rejected' }) as Record<string, string>)[kind] ?? kind.replaceAll('_', ' ').replaceAll('-', ' ');
function path(item: Item, role: string) {
  if (role === 'ADMIN') {
    if (item.kind === 'DONATION_RESERVED' || item.kind === 'DONATION_AVAILABLE') return `/admin/donations/${item.resourceId}`;
    return `/admin/deliveries/${item.resourceId}`;
  }
  if (item.kind === 'DONATION_AVAILABLE') return `/orphanage/donations/${item.resourceId}`;
  if (item.kind === 'DELIVERY_AVAILABLE') return `/volunteer/tasks?taskId=${encodeURIComponent(item.resourceId)}`;
  if (item.kind === 'DONATION_RESERVED') return role === 'DONOR' ? `/donor/donations/${item.resourceId}` : `/orphanage/donations/${item.resourceId}`;
  return role === 'DONOR' ? `/donor/deliveries/${item.resourceId}` : role === 'ORPHANAGE' ? `/orphanage/deliveries/${item.resourceId}` : `/volunteer/delivery?id=${encodeURIComponent(item.resourceId)}`;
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
    let stopped = false;
    let unsubscribe = () => {};
    const refresh = () => { void cache.invalidateQueries({ predicate: q => q.queryKey[0] === 'private' && workflowQueries.has(String(q.queryKey[1]).toLowerCase()) }); };
    const sync = () => { if ('Notification' in window && Notification.permission === 'granted') void enablePush(false).catch(() => {}); };
    sync();
    void listenPush(refresh).then(stop => { if (stopped) stop(); else unsubscribe = stop; }).catch(() => {});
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
    const socket = io(socketOrigin, { path: '/api/socket.io', auth: (callback) => callback({ accessToken: useAuth.getState().accessToken }),
      transports: !import.meta.env.DEV && !import.meta.env.VITE_SOCKET_URL ? ['polling'] : ['polling', 'websocket'] });
    let connectedToken = useAuth.getState().accessToken;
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
            // Delivery transitions refresh lists, totals, capacity and this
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
    socket.on('connect', () => { connectedToken = useAuth.getState().accessToken; socketAuthRetries.current = 0; refresh(); });
    socket.on('notification-created', deliveryEvent);
    socket.on('donation-updated', deliveryEvent);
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
      if (eventName !== 'location-updated' && eventName !== 'notification-created' && event?.deliveryId) deliveryEvent(event);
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
            <div><h2>Notifications</h2><small>{unread ? `${unread} unread` : 'You’re all caught up'}</small></div>
            <button type="button" className="fg-notification-close" aria-label="Close notifications" onClick={close}><X size={18} /></button>
          </div>
          <div className="fg-notification-toolbar">
            <span>Inbox</span>
            <button type="button" disabled={!unread || all.isPending || mark.isPending} onClick={() => all.mutate()}><CheckCheck size={16} /> {all.isPending ? 'Updating…' : 'Mark all read'}</button>
          </div>
          <div className="fg-notification-list" aria-busy={q.isPending}>
            {q.isError && <div className="fg-notification-empty"><p role="alert">{apiError(q.error).message}</p><button type="button" onClick={() => void q.refetch()}><RefreshCw size={15} /> Retry</button></div>}
            {q.isPending && <div className="fg-notification-empty" role="status">Loading notifications…</div>}
            {!q.isError && items.length === 0 && <div className="fg-notification-empty"><span className="fg-notification-empty-icon"><BellOff size={25} /></span><strong>No notifications yet</strong></div>}
            {items.map(item => (
              <button type="button" key={item.id} className={`fg-notification-row ${item.readAt ? '' : 'unread'}`} onClick={() => {
                if (!item.readAt) mark.mutate(item.id);
                setOpen(false); navigate(path(item, user.role));
              }}>
                <span className="fg-notification-row-icon"><Bell size={17} /></span>
                <span className="fg-notification-row-copy"><strong>{title(item.kind)}</strong><time dateTime={item.createdAt}>{localTime(item.createdAt)}</time></span>
                {!item.readAt && <span className="fg-notification-dot" aria-label="Unread" />}
              </button>
            ))}
            {q.hasNextPage && <button type="button" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading older notifications…' : 'Load older notifications'}</button>}
          </div>
        </section>
      )}
      {toast && !successMessage && <div className="fg-notification-toast"><span role="status">{toast}</span><button type="button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16} /></button></div>}
    </div>
  );
}
