import { Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from 'react';

import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { useWorkspaceUpdates } from '@/lib/workspace-updates';
import { Action, Heading, PageBody, Panel, Pending, s, useResource } from '@/components/foodguard/DonorUI';
import { mergeNotificationPages } from '@/lib/routes';
import { NotificationControls, NotificationGroups } from './NotificationGroups';
import type { NotificationRecord } from '@/lib/notification-presentation';

type Notification = NotificationRecord;
export default function Notifications() {
  const { request, user } = useAuth();
  const { refreshInbox } = useWorkspaceUpdates();
  const socket = useRealtime();
  const inbox = useResource(useCallback(() => request<{ data: { items: Notification[]; unread: number; nextCursor: string | null } }>('/v1/notifications'), [request]), true);
  const retry = useRef(inbox.retry);
  useEffect(() => { retry.current = inbox.retry; }, [inbox.retry]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState<Notification[]>([]);
  const [next, setNext] = useState<string | null>();
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  useFocusEffect(useCallback(() => {
    setExtra([]); setNext(undefined);
    if (!socket) return;
    const refresh = () => { setExtra([]); setNext(undefined); retry.current(); };
    const onNotification = (event: { ownerId?: string }) => { if (event.ownerId === user?.id) refresh(); };
    socket.on('notification-created', onNotification);
    socket.on('connect', refresh);
    return () => { socket.off('notification-created', onNotification); socket.off('connect', refresh); };
  }, [socket, user?.id]));
  const open = async (item: Notification) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
    if (!item.readAt) {
      try { await request('/v1/notifications/' + encodeURIComponent(item.id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }) }); refreshInbox(); }
      catch (e) { setError(e instanceof Error ? e.message : 'Could not mark notification as read.'); return; }
    }
    setExtra([]); setNext(undefined); inbox.retry();
    if (user?.role === 'DONOR') {
      if (item.kind === 'DONATION_RESERVED' || item.kind === 'DONATION_AVAILABLE') router.push({ pathname: '/donor/detail', params: { id: item.resourceId } });
      else if (item.kind.startsWith('FOOD_REQUIREMENT_')) router.push({ pathname: '/donor/activity', params: { view: 'requests', requirement: item.resourceId } });
      else router.push({ pathname: '/donor/delivery', params: { id: item.resourceId } });
    } else if (user?.role === 'VOLUNTEER') {
      if (item.kind === 'DELIVERY_AVAILABLE') router.push({ pathname: '/volunteer/tasks', params: { taskId: item.resourceId } });
      else router.push({ pathname: '/volunteer/delivery', params: { id: item.resourceId } });
    } else if (item.kind === 'DONATION_AVAILABLE' || item.kind === 'DONATION_RESERVED') router.push({ pathname: '/orphanage/food', params: { id: item.resourceId } });
    else if (!item.kind.startsWith('FOOD_REQUIREMENT_')) router.push({ pathname: '/orphanage/delivery', params: { id: item.resourceId } });
    else if (process.env.EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED === 'true') router.push({ pathname: '/orphanage/requests', params: { requirement: item.resourceId } });
    else setError('Food requests are unavailable.');
    } finally { setBusy(false); }
  };
  const markAll = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await request('/v1/notifications/read-all', { method: 'POST' }); setExtra([]); setNext(undefined); inbox.retry(); refreshInbox(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not mark notifications as read.'); }
    finally { setBusy(false); }
  };
  const loadMore = async () => {
    const cursor = next === undefined ? inbox.value?.data.nextCursor : next;
    if (!cursor || busy) return;
    setBusy(true); setError('');
    try { const page = await request<{ data: { items: Notification[]; nextCursor: string | null } }>('/v1/notifications?cursor=' + encodeURIComponent(cursor)); setExtra(previous => [...previous, ...page.data.items]); setNext(page.data.nextCursor); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load more notifications.'); }
    finally { setBusy(false); }
  };
  const items = mergeNotificationPages(inbox.value?.data.items ?? [], extra).filter(item => tab === 'all' || !item.readAt);
  const more = next === undefined ? inbox.value?.data.nextCursor : next;
  return <PageBody><Heading title="Notifications" subtitle={inbox.value ? `${inbox.value.data.unread} unread` : ''} />{!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}{inbox.value && !!inbox.error && <Pending {...inbox} />}{!inbox.value ? <Pending {...inbox} /> : <Panel><NotificationControls unread={inbox.value.data.unread} disabled={busy || !inbox.value.data.unread} onMarkAll={() => void markAll()} tab={tab} onTab={setTab} />{items.length ? <NotificationGroups items={items} disabled={busy} onOpen={item => void open(item)} /> : <View style={{ alignItems: 'center', padding: 24 }}><Text style={s.heading}>{tab === 'unread' ? (more ? 'No unread notifications in loaded results' : "You\'re all caught up") : 'No notifications yet'}</Text></View>}{more && <Action title={busy ? 'Loading...' : 'Load older notifications'} disabled={busy} onPress={() => void loadMore()} />}</Panel>}</PageBody>;
}
