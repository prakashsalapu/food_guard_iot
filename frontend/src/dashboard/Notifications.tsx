import { successToastVisible, useSuccessToast } from '../components/ui/feedback';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, BellOff, CheckCheck, X, RefreshCw, PackageCheck, MapPin, Truck, CircleCheck, TriangleAlert, CircleX, Radio, Leaf, Info, ChevronRight } from 'lucide-react';
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { accountClient, apiError } from '../auth/api';
import { useAuth } from '../auth/store';
import { useSessionSocket } from '../auth/SessionMonitor';
import { enablePush, listenPush, pushConfigured } from '../pwa/push';
import { soundForNotification } from '../pwa/notification-sound';
import { locationSchema } from '../volunteer/api';

export const notificationSchema = z.object({ id: z.string(), eventId: z.string().optional(), kind: z.string(), resourceId: z.string(), createdAt: z.string(), readAt: z.string().nullable(), availability: z.string().nullish(), content: z.object({ title: z.string(), description: z.string() }).optional(), context: z.object({ state: z.string().nullish(), actorName: z.string().nullish(), donorName: z.string().nullish(), organizationName: z.string().nullish(), category: z.string().nullish(), quantity: z.string().nullish(), unit: z.string().nullish(), deadline: z.string().nullish(), distanceM: z.number().nullish() }).nullish() });
const inbox = z.object({ data: z.object({ items: z.array(notificationSchema), unread: z.number(), nextCursor: z.string().nullable().default(null) }) });
type Item = z.infer<typeof notificationSchema>;
const notificationStyles: Record<string, { title: string; description: string; tone: string; icon: typeof Bell }> = {
  donation_available: { title: 'Food available nearby', description: 'A donation is available to view.', tone: 'teal', icon: Leaf },
  food_requirement_available: { title: 'Food requested nearby', description: 'An organization needs food.', tone: 'teal', icon: Leaf },
  food_requirement_urgent: { title: 'Urgent food request nearby', description: 'An organization urgently needs food.', tone: 'orange', icon: TriangleAlert },
  food_requirement_accepted: { title: 'Your food request has been accepted.', description: 'A donor has agreed to fulfil your request.', tone: 'green', icon: PackageCheck },
  food_requirement_accepted_by_you: { title: 'You have successfully accepted the food request.', description: 'Your donation is linked to this request.', tone: 'green', icon: PackageCheck },
  food_requirement_unavailable: { title: 'This food request is no longer available.', description: 'Another donor has accepted this request.', tone: 'grey', icon: CircleX },
  food_requirement_pending: { title: 'Food request reopened', description: 'The previous delivery ended and the request is open again.', tone: 'orange', icon: RefreshCw },
  food_requirement_cancelled: { title: 'Food request cancelled', description: 'This food request is no longer active.', tone: 'grey', icon: CircleX },
  food_requirement_expired: { title: 'Food request expired', description: 'The requested time has passed.', tone: 'orange', icon: TriangleAlert },
  donation_reserved: { title: 'Food reserved', description: 'A donation has been reserved.', tone: 'green', icon: PackageCheck },
  delivery_available: { title: 'Delivery task available', description: 'A delivery task is available to view.', tone: 'blue', icon: MapPin },
  delivery_claimed: { title: 'Volunteer assigned', description: 'A volunteer has claimed the delivery.', tone: 'blue', icon: Truck },
  delivery_receipt_confirmed: { title: 'Delivery received', description: 'The orphanage has confirmed receipt of the delivery.', tone: 'green', icon: CircleCheck },
  pickup: { title: 'Food picked up', description: 'The pickup has been recorded.', tone: 'green', icon: PackageCheck },
  receipt: { title: 'Delivery completed', description: 'The delivery receipt has been recorded.', tone: 'green', icon: CircleCheck },
  reject: { title: 'Delivery rejected', description: 'A delivery was rejected.', tone: 'red', icon: CircleX },
  'device-status': { title: 'Device assignment updated', description: 'The delivery device assignment changed.', tone: 'purple', icon: Radio },
  'alert-resolved': { title: 'Alert reviewed', description: 'A delivery alert has been reviewed.', tone: 'green', icon: CircleCheck },
  'delivery-updated': { title: 'Delivery activity', description: 'Open the delivery to view its details.', tone: 'blue', icon: Truck },
};
function presentation(item: Item, role?: string) {
  const { kind, context } = item;
  const normalized = kind.toLowerCase();
  const known = notificationStyles[normalized];
  if (known) {
    if (item.content) return { ...known, ...item.content };
    const human = (value: string) => value.replace(/_/g, ' ').toLowerCase();
    const amount = context?.quantity && context.unit ? `${Number(context.quantity)} ${context.unit === 'SERVING' ? (Number(context.quantity) === 1 ? 'serving' : 'servings') : human(context.unit)}` : undefined;
    const food = context?.category ? human(context.category) : undefined;
    if (['food_requirement_available', 'food_requirement_urgent'].includes(normalized) && context && amount && food) {
      const deadline = context.deadline && Number.isFinite(Date.parse(context.deadline)) ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(context.deadline)) : undefined;
      const distance = context.distanceM != null ? `${(context.distanceM / 1000).toFixed(1)} km away` : undefined;
      return { ...known, title: `${amount} of ${food} requested${normalized.endsWith('urgent') ? ' urgently' : ''}`, description: [context.organizationName ? `Orphanage ${context.organizationName} needs food` : 'An organization needs food', deadline ? `by ${deadline}` : null, distance].filter(Boolean).join(' · ') };
    }
    if (normalized === 'food_requirement_accepted' && context?.actorName) return { ...known, title: `Donor ${context.actorName} has accepted your food request`, description: amount && food ? `Your request for ${amount} of ${food} is being fulfilled.` : known.description };
    if (normalized === 'delivery_receipt_confirmed') return { ...known, title: 'Delivery Completed', description: role === 'ORPHANAGE' ? 'Your food delivery has been received.' : role === 'VOLUNTEER' ? 'Your delivery is complete. Receipt confirmed.' : context?.organizationName ? `${context.organizationName} confirmed receipt of the food.` : 'The recipient confirmed receipt of the food.' };
    if (normalized === 'delivery-updated') {
      if (context?.state === 'ASSIGNED') return { ...known, title: context.actorName ? `Volunteer ${context.actorName} is handling your delivery` : 'A volunteer accepted the delivery', description: 'Your delivery has been assigned to a volunteer.' };
      if (context?.state === 'HEADING_TO_PICKUP') {
        if (role === 'VOLUNTEER') return { ...known, title: amount && food && context?.donorName ? `Collect ${amount} of ${food} from Donor ${context.donorName}` : 'Head to the pickup location', description: 'Open the delivery for pickup details.' };
        if (role === 'ORPHANAGE') return { ...known, title: context.actorName && context.donorName ? `Volunteer ${context.actorName} is collecting your food from Donor ${context.donorName}` : context.actorName ? `Volunteer ${context.actorName} is collecting your food` : 'Your food is being collected', description: 'The volunteer is on the way to collect the food.' };
        return { ...known, title: context.actorName ? `Volunteer ${context.actorName} is heading to your pickup location` : 'Your volunteer is heading to pickup', description: 'The volunteer is on the way to collect the food.' };
      }
      if (context?.state === 'PICKED_UP') return { ...known, title: 'The food has been picked up', description: context.actorName ? `Volunteer ${context.actorName} has collected the food.` : 'The volunteer has collected the food.' };
      if (context?.state === 'IN_TRANSIT') return { ...known, title: 'Your food is on its way!', description: context.organizationName ? `The delivery is on its way to Orphanage ${context.organizationName}.` : 'The food is on its way to the orphanage.' };
    }
    return known;
  }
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
  if (item.kind.startsWith('FOOD_REQUIREMENT_') && ['DONOR', 'ORPHANAGE'].includes(role)) return `/${role.toLowerCase()}/requests?requirement=${encodeURIComponent(item.resourceId)}`;
  if (role === 'ADMIN') {
    if (item.kind === 'DONATION_RESERVED' || item.kind === 'DONATION_AVAILABLE') return `/admin/donations/${item.resourceId}`;
    return `/admin/deliveries/${item.resourceId}`;
  }
  if (item.kind === 'DONATION_AVAILABLE') return `/orphanage/donations/${item.resourceId}`;
  if (item.kind === 'DELIVERY_AVAILABLE') return `/volunteer/tasks?taskId=${encodeURIComponent(item.resourceId)}`;
  if (item.kind === 'DONATION_RESERVED') return role === 'DONOR' ? `/donor/donations/${item.resourceId}` : `/orphanage/donations/${item.resourceId}`;
  return role === 'DONOR' ? `/donor/deliveries/${item.resourceId}` : role === 'ORPHANAGE' ? `/orphanage/deliveries/${item.resourceId}` : `/volunteer/delivery?id=${encodeURIComponent(item.resourceId)}`;
}
export function NotificationGroups({ items, onOpen, role }: { items: Item[]; onOpen: (item: Item) => void; role?: string }) {
  return <>{(['Today', 'Yesterday', 'Earlier'] as const).map(day => {
    const group = items.filter(item => notificationDay(item.createdAt) === day);
    if (!group.length) return null;
    return <section className="fg-notification-group" key={day} aria-label={day}><h3>{day}</h3>{group.map(item => {
      const base = presentation(item, role);
      const { title, description, tone, icon: Icon } = item.availability === 'ALREADY_RESERVED' ? { ...base, title: 'Donation Already Reserved' } : item.availability === 'ALREADY_ASSIGNED' ? { ...base, title: 'Delivery Already Assigned' } : base;
      return <button type="button" key={item.id} className={`fg-notification-row ${item.readAt ? '' : 'unread'}`} onClick={() => onOpen(item)}>
        <span className={`fg-notification-row-icon is-${tone}`}><Icon size={18} aria-hidden="true" /></span>
        <span className="fg-notification-row-copy"><strong>{title}</strong><span>{description}</span><span className="fg-notification-action">{item.kind.toLowerCase().startsWith('food_requirement_') ? 'View food request' : item.kind.toLowerCase().includes('delivery') ? 'View delivery' : 'View details'} →</span><time dateTime={item.createdAt}>{notificationAge(item.createdAt)}</time></span>
        {!item.readAt && <span className="fg-notification-dot" aria-label="Unread" />}
      </button>;
    })}</section>;
  })}</>;
}
const workflowQueries = new Set(['notifications', 'admin-notifications', 'admin-overview', 'admin', 'food', 'volunteer', 'donor', 'orphanage', 'profile', 'profile-donations', 'volunteer-pair', 'device-registry', 'delivery-road-route']);
export function Notifications() {
  const user = useAuth(s => s.user);
  const userId = useAuth(s => s.user?.id);
  const socket = useSessionSocket();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [toast, setToast] = useState('');
  const successMessage = useSuccessToast(state => state.message);
  useEffect(() => { if (successMessage) setToast(''); }, [successMessage]);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [, setClock] = useState(0);
  useEffect(() => { if (!open) return; const timer = window.setInterval(() => setClock(value => value + 1), 60000); return () => window.clearInterval(timer); }, [open]);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const location = useLocation();
  const toastTimer = useRef<number | undefined>(undefined);
  const known = useRef<{ userId: string; ids: Set<string> } | null>(null);
  const liveEvents = useRef(new Set<string>());
  useEffect(() => { liveEvents.current.clear(); }, [userId]);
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
  const visibleItems = tab === 'unread' ? items.filter(item => !item.readAt) : items;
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
    if (!userId || !socket) return;
    let connectedAt = Date.now();
    let refreshing: Promise<void> | undefined;
    let refreshAgain = false;
    let recoverAll = false;
    let recoveryCutoff = 0;
    const changedDeliveries = new Set<string>();
    const refresh = (deliveryId?: string, since = Infinity) => {
      if (deliveryId) changedDeliveries.add(deliveryId);
      else { recoverAll = true; recoveryCutoff = Math.max(recoveryCutoff, since); }
      refreshAgain = true;
      if (refreshing) return;
      refreshing = (async () => {
        while (refreshAgain && !disposed) {
          refreshAgain = false;
          const recovery = recoverAll;
          const cutoff = recoveryCutoff;
          const ids = new Set(changedDeliveries);
          recoverAll = false;
          recoveryCutoff = 0;
          changedDeliveries.clear();
          await cache.invalidateQueries({ predicate: query => {
            const key = query.queryKey;
            if (key[0] !== 'private' || !workflowQueries.has(String(key[1]).toLowerCase())) return false;
            if (recovery) return query.isActive() && query.state.dataUpdatedAt <= cutoff &&
              !['profile', 'delivery-road-route', 'device-registry', 'volunteer-pair'].includes(String(key[1]).toLowerCase()) &&
              !(key[1] === 'food' && key[2] === 'photo');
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
    let disposed = false;
    let hadConnection = false;
    let disconnectedAt = 0;
    let awayAt: number | undefined;
    let lastRecoveryAt = 0;
    const recover = (since: number, includeProfile = false) => {
      if (includeProfile) void cache.invalidateQueries({ queryKey: ['private', 'profile'], predicate: query => query.isActive() && query.state.dataUpdatedAt <= since }, { cancelRefetch: false });
      if (Date.now() - lastRecoveryAt < 5000) return;
      lastRecoveryAt = Date.now();
      refresh(undefined, since);
    };
    const onConnect = () => {
      connectedAt = Date.now();
      if (hadConnection) recover(disconnectedAt);
      else void cache.invalidateQueries({ queryKey: ['private', 'notifications'], predicate: query => query.isActive() && query.state.dataUpdatedAt > 0 }, { cancelRefetch: false });
      hadConnection = true;
    };
    const onDisconnect = () => { disconnectedAt = Date.now(); };
    const away = () => { awayAt ??= Date.now(); };
    const resume = () => {
      const since = awayAt;
      awayAt = undefined;
      if (since !== undefined && Date.now() - since >= 60000) recover(since, true);
    };
    const visibility = () => { if (document.visibilityState === 'hidden') away(); else resume(); };
    const onNotification = (event: { eventId?: string; deliveryId?: string }) => { deliveryEvent(event); sound(event); };
    const onAvailability = () => refresh();
    const onDonation = (event: { eventId?: string; deliveryId?: string }) => { deliveryEvent(event); sound(event); };
    const onAny = (eventName: string, event: { eventId?: string; deliveryId?: string }) => {
      if (!['route-updated', 'location-updated', 'notification-created', 'donation-updated'].includes(eventName) && event?.deliveryId) { deliveryEvent(event); sound(event); }
    };
    const onLocation = (event: { deliveryId?: string; eventId?: string; data?: { location?: unknown } }) => {
      if (!event?.deliveryId) return;
      if (event.eventId) {
        if (liveEvents.current.has(event.eventId)) return;
        if (liveEvents.current.size >= 1000) liveEvents.current.clear();
        liveEvents.current.add(event.eventId);
      }
      const accepted = locationSchema.safeParse(event.data?.location);
      if (accepted.success && Number.isFinite(Date.parse(accepted.data.capturedAt))) {
        const point = accepted.data;
        cache.setQueryData<z.infer<typeof locationSchema>>(['private', 'volunteer', 'location', event.deliveryId], previous => previous && Date.parse(previous.capturedAt) >= Date.parse(point.capturedAt) ? previous : { ...point, stale: Date.now() - Date.parse(point.capturedAt) >= 60000 });
        return;
      }
      // GPS changes only the point and route. Reloading every dashboard query on
      // each fix needlessly competes with delivery commands for database slots.
      void cache.invalidateQueries({ queryKey: ['private', 'volunteer', 'location', event.deliveryId] }, { cancelRefetch: false });
      const routeKey = ['private', 'delivery-road-route', event.deliveryId];
      void cache.invalidateQueries({ queryKey: routeKey, predicate: query => Date.now() - Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt) >= 60000 }, { cancelRefetch: false });
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('notification-created', onNotification);
    socket.on('availability-changed', onAvailability);
    socket.on('donation-updated', onDonation);
    socket.onAny(onAny);
    const onRoute = (event: { deliveryId?: string }) => { if (event.deliveryId) void cache.invalidateQueries({ queryKey: ['private', 'delivery-road-route', event.deliveryId], predicate: query => Date.now() - Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt) >= 60000 }, { cancelRefetch: false }); };
    socket.on('route-updated', onRoute);
    socket.on('location-updated', onLocation);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', away);
    window.addEventListener('focus', resume);
    if (socket.connected) onConnect();
    return () => { disposed = true; document.removeEventListener('visibilitychange', visibility); window.removeEventListener('blur', away); window.removeEventListener('focus', resume); socket.off('connect', onConnect); socket.off('disconnect', onDisconnect); socket.off('notification-created', onNotification); socket.off('availability-changed', onAvailability); socket.off('donation-updated', onDonation); socket.offAny(onAny); socket.off('location-updated', onLocation); socket.off('route-updated', onRoute); };
  }, [userId, socket, cache, showToast]);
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
            <div className="fg-notification-tabs" role="tablist" aria-label="Filter notifications"><button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>All</button><button type="button" role="tab" aria-selected={tab === 'unread'} onClick={() => setTab('unread')}>Unread{unread ? ` (${unread})` : ''}</button></div>
            <button type="button" disabled={!unread || all.isPending || mark.isPending} onClick={() => all.mutate()}><CheckCheck size={16} /> {all.isPending ? 'Updating…' : 'Mark all read'}</button>
          </div>
          <div className="fg-notification-list" aria-busy={q.isPending}>
            {q.isError && <div className="fg-notification-empty"><p role="alert">{apiError(q.error).message}</p><button type="button" onClick={() => void q.refetch()}><RefreshCw size={15} /> Retry</button></div>}
            {q.isPending && <div className="fg-notification-empty" role="status">Loading notifications…</div>}
            {!q.isPending && !q.isError && visibleItems.length === 0 && <div className="fg-notification-empty"><span className="fg-notification-empty-icon"><BellOff size={25} /></span><strong>{tab === 'unread' ? (q.hasNextPage ? 'No unread notifications in loaded results' : 'You’re all caught up') : 'No notifications yet'}</strong></div>}
            <NotificationGroups role={user.role} items={visibleItems} onOpen={item => { if (!item.readAt) mark.mutate(item.id); setOpen(false); navigate(notificationPath(item, user.role)); }} />
            {q.hasNextPage && <button className="fg-notification-load-more" type="button" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading older notifications…' : 'Load older notifications'}</button>}
          </div>
          {user.role === 'ADMIN' && <button type="button" className="fg-notification-view-all" onClick={() => { setOpen(false); navigate('/admin/notifications'); }}>View all notifications <ChevronRight size={16} aria-hidden="true" /></button>}
        </section>
      )}
      {toast && !successMessage && <div className="fg-notification-toast"><span role="status">{toast}</span><button type="button" aria-label="Dismiss notification" onClick={() => setToast('')}><X size={16} /></button></div>}
    </div>
  );
}
