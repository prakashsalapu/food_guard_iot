import { useEffect } from 'react';
import { router, type Href } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import { useAuth } from './auth';
import { nativePushDestination, parseNativePush } from './native-push-data';

export function NotificationLinks() {
  const { user, busy, isCurrentSession, getSessionGeneration, request } = useAuth();
  useEffect(() => {
    if (!user || busy) return;
    let active = true;
    const generation = getSessionGeneration();
    const seen = new Set<string>();
    const opening = new Set<string>();
    const open = async (response: Notifications.NotificationResponse | null) => {
      const push = parseNativePush(response?.notification.request.content.data, Date.now(), Infinity);
      if (!active || !push || push.ownerId !== user.id || seen.has(push.eventId) || opening.has(push.eventId) || !isCurrentSession(user.id, generation)) return;
      const destination = nativePushDestination(push.path, user.role);
      if (!destination) return;
      opening.add(push.eventId);
      // The existing API authorizes the owner; the destination screen authorizes its resource.
      try {
        await request('/v1/notifications/' + encodeURIComponent(push.notificationId), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }) });
        if (!active || !isCurrentSession(user.id, generation)) return;
        seen.add(push.eventId);
        await Notifications.clearLastNotificationResponseAsync();
        router.push(destination as Href);
      } catch { /* Keep the response available for a later authenticated retry. */ }
      finally { opening.delete(push.eventId); }
    };
    const listener = Notifications.addNotificationResponseReceivedListener(response => { void open(response); });
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const resumed = AppState.addEventListener('change', state => { if (state === 'active') void Notifications.getLastNotificationResponseAsync().then(open).catch(() => {}); });
    return () => { active = false; listener.remove(); resumed.remove(); };
  }, [user, busy, request, getSessionGeneration, isCurrentSession]);
  return null;
}
