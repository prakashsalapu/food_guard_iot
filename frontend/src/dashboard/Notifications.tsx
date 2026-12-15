import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { accountClient, apiError } from '../auth/api';
import { useAuth } from '../auth/store';

const notification = z.object({ id: z.string(), kind: z.string(), resourceId: z.string(), createdAt: z.string(), readAt: z.string().nullable() });
const inbox = z.object({ data: z.object({ items: z.array(notification), unread: z.number() }) });
type Item = z.infer<typeof notification>;
const title = (kind: string) => ({ DONATION_AVAILABLE: 'Food available nearby', DONATION_RESERVED: 'Food reserved', DELIVERY_AVAILABLE: 'Delivery task nearby', 'delivery-updated': 'Delivery updated', delivery_claimed: 'Volunteer assigned', pickup: 'Food picked up', receipt: 'Delivery completed', reject: 'Delivery rejected' })[kind] ?? kind.replaceAll('_', ' ').replaceAll('-', ' ');
function path(item: Item, role: string) {
  if (role === 'ADMIN') {
    if (item.kind === 'DONATION_RESERVED' || item.kind === 'DONATION_AVAILABLE') return `/admin/donations/${item.resourceId}`;
    return `/admin/deliveries/${item.resourceId}`;
  }
  if (item.kind === 'DONATION_AVAILABLE') return `/orphanage/donations/${item.resourceId}`;
  if (item.kind === 'DELIVERY_AVAILABLE') return '/volunteer/tasks';
  if (item.kind === 'DONATION_RESERVED') return role === 'DONOR' ? `/donor/donations/${item.resourceId}` : `/orphanage/donations/${item.resourceId}`;
  return role === 'DONOR' ? `/donor/deliveries/${item.resourceId}` : role === 'ORPHANAGE' ? `/orphanage/deliveries/${item.resourceId}` : '/volunteer/delivery';
}
export function Notifications() {
  const user = useAuth(s => s.user);
  const userId = useAuth(s => s.user?.id);
  const token = useAuth(s => s.accessToken);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['private', 'notifications'], queryFn: async () => inbox.parse((await accountClient.get('/notifications')).data).data, enabled: !!user, refetchInterval: 30000 });
  const mark = useMutation({ mutationFn: (id: string) => accountClient.patch(`/notifications/${id}`, { read: true }), onSuccess: async (_response, id) => {
    await cache.cancelQueries({ queryKey: ['private', 'notifications'] });
    cache.setQueryData<z.infer<typeof inbox>['data']>(['private', 'notifications'], old => old && ({ items: old.items.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item), unread: Math.max(0, old.unread - (old.items.find(item => item.id === id)?.readAt ? 0 : 1)) }));
    await cache.invalidateQueries({ queryKey: ['private', 'notifications'] });
  } });
  const all = useMutation({ mutationFn: () => accountClient.post('/notifications/read-all'), onSuccess: async () => {
    await cache.cancelQueries({ queryKey: ['private', 'notifications'] });
    cache.setQueryData<z.infer<typeof inbox>['data']>(['private', 'notifications'], old => old && ({ items: old.items.map(item => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })), unread: 0 }));
    await cache.invalidateQueries({ queryKey: ['private', 'notifications'] });
  } });
  useEffect(() => {
    // Vercel's REST rewrite cannot carry the WebSocket upgrade. Use the
    // configured public backend origin in production; polling remains a fallback.
    if (!token || !userId || (!import.meta.env.DEV && !import.meta.env.VITE_SOCKET_URL)) return;
    const socketOrigin = import.meta.env.VITE_SOCKET_URL || new URL(
      accountClient.defaults.baseURL!, window.location.origin,
    ).origin;
    const socket = io(socketOrigin, { path: '/api/socket.io', auth: { accessToken: token }, transports: ['websocket'] });
    const refresh = () => { void cache.invalidateQueries({ predicate: query => query.queryKey[0] === 'private' && query.queryKey[1] !== 'current-user' }); };
    socket.on('connect', refresh);
    socket.on('notification-created', () => { setToast('New FoodGuard update'); refresh(); });
    socket.on('delivery-updated', refresh);
    socket.on('location-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => { window.removeEventListener('focus', refresh); socket.disconnect(); };
  }, [token, userId, cache]);
  if (!user) return null;
  return <div className="fg-notifications">
    <button type="button" className="fg-icon-button" aria-label={`Notifications, ${q.data?.unread ?? 0} unread`} onClick={() => setOpen(!open)}><Bell size={19} />{q.data?.unread ? <span>{q.data.unread}</span> : null}</button>
    {open && <div className="fg-notification-menu"><div><strong>Notifications</strong><button type="button" disabled={!q.data?.unread || all.isPending} onClick={() => all.mutate()}>Mark all read</button></div>
      {q.isError && <p role="alert">{apiError(q.error).message}</p>}
      {q.isPending && <p>Loading notifications…</p>}
      {q.data?.items?.length === 0 && <p>No notifications yet.</p>}
      {q.data?.items?.map(item => <button type="button" key={item.id} className={item.readAt ? '' : 'unread'} onClick={() => { if (!item.readAt) mark.mutate(item.id); setOpen(false); navigate(path(item, user.role)); }}><strong>{title(item.kind)}</strong><span>{item.kind.replaceAll('_', ' ').replaceAll('-', ' ')}</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></button>)}
    </div>}
    {toast && <div role="status" className="fg-notification-toast" onClick={() => setToast('')}>{toast}</div>}
  </div>;
}
