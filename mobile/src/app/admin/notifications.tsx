import { Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from 'react';

import { router, useFocusEffect } from 'expo-router';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { notificationColors } from '@/constants/native-theme';
import { useFoodguardAppearance } from '@/lib/appearance';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { useWorkspaceUpdates } from '@/lib/workspace-updates';
import { NotificationControls, NotificationGroups } from '@/components/foodguard/NotificationGroups';
import { mergeNotificationPages } from '@/lib/routes';
import { Action, PageBody, Panel, Pending, s, useResource } from '@/components/foodguard/DonorUI';

type Item = { id: string; kind: string; resourceId: string; createdAt: string; readAt: string | null; content?: { title: string; description: string } };
type Inbox = { data: { items: Item[]; unread: number; nextCursor: string | null } };
export default function Notifications() {
  const { request, user } = useAuth();
  const { dark } = useFoodguardAppearance();
  const c = notificationColors[dark ? 'dark' : 'light'];
  const { refreshInbox } = useWorkspaceUpdates();
  const socket = useRealtime();
  const inbox = useResource(useCallback(() => request<Inbox>('/v1/notifications'), [request]), true);
  const retry = useRef(inbox.retry);
  useEffect(() => { retry.current = inbox.retry; }, [inbox.retry]);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [extra, setExtra] = useState<Item[]>([]), [cursor, setCursor] = useState<string | null | undefined>();
  const reset = useCallback(() => { setExtra([]); setCursor(undefined); }, []);
  useFocusEffect(useCallback(() => {
    if (!socket) return;
    const refresh = () => { reset(); retry.current(); };
    const changed = (event: { ownerId?: string }) => { if (event.ownerId === user?.id) refresh(); };
    socket.on('notification-created', changed); socket.on('connect', refresh);
    return () => { socket.off('notification-created', changed); socket.off('connect', refresh); };
  }, [socket, user?.id, reset]));
  const markAll = async () => {
    if (busy) return; setBusy(true); setError('');
    try { await request('/v1/notifications/read-all', { method: 'POST' }); reset(); inbox.retry(); refreshInbox(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update notifications.'); }
    finally { setBusy(false); }
  };
  const open = async (item: Item) => {
    if (busy) return; setBusy(true); setError('');
    try {
      if (!item.readAt) { await request('/v1/notifications/' + encodeURIComponent(item.id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }) }); refreshInbox(); }
      reset(); inbox.retry();
      router.push(item.kind === 'DONATION_RESERVED' || item.kind === 'DONATION_AVAILABLE' ? { pathname: '/admin/record', params: { id: item.resourceId } } : { pathname: '/admin/delivery', params: { id: item.resourceId } });
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to open notification.'); }
    finally { setBusy(false); }
  };
  const more = async () => {
    const next = cursor === undefined ? inbox.value?.data.nextCursor : cursor;
    if (!next || busy) return; setBusy(true); setError('');
    try {
      const result = await request<Inbox>('/v1/notifications?cursor=' + encodeURIComponent(next));
      setExtra(previous => { const known = new Set([...(inbox.value?.data.items ?? []), ...previous].map(item => item.id)); return [...previous, ...result.data.items.filter(item => !known.has(item.id))]; });
      setCursor(result.data.nextCursor);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load older notifications.'); }
    finally { setBusy(false); }
  };
  const items = mergeNotificationPages(inbox.value?.data.items ?? [], extra);
  const next = cursor === undefined ? inbox.value?.data.nextCursor : cursor;
  return <PageBody><View style={{gap:6}}><Text style={[s.kicker,{fontSize:10}]}>ADMINISTRATOR WORKSPACE</Text><Text style={{fontFamily:'Inter-Regular',fontSize:13,lineHeight:20,color:'#5f7066'}}>Events addressed to your administrator account.</Text></View>{!inbox.value ? <Pending {...inbox} /> : <Panel compact><NotificationControls unread={inbox.value.data.unread} disabled={busy || !inbox.value.data.unread} onMarkAll={() => void markAll()} />{!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}{inbox.error && <Pending {...inbox} />}{items.length ? <NotificationGroups items={items} disabled={busy} onOpen={item => void open(item)} /> : <View style={{minHeight:150,alignItems:'center',justifyContent:'center',gap:12}}><View style={{height:40,width:40,borderRadius:10,backgroundColor:c.icon,alignItems:'center',justifyContent:'center'}}><Feather name="inbox" size={18} color={c.accent}/></View><Text style={{fontFamily:'Inter-SemiBold',fontSize:12,color:c.text}}>No notifications</Text></View>}{next && <Action title={busy ? 'Loading…' : 'Load older notifications'} disabled={busy} onPress={() => void more()} />}</Panel>}</PageBody>;
}
