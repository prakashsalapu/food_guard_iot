import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useAudioPlayer } from 'expo-audio';
import { useAuth } from './auth';
import { useRealtime } from './realtime';
import { notificationTone, soundEventIsEligible } from './preferences';
import { claimNativeNotificationSound, ensureNativeNotificationChannels } from './native-notifications';

const soundKey = 'foodguard.notification.sound.v1';
type SoundContextValue = { sound: boolean; ready: boolean; setSound: (value: boolean) => Promise<void> };
const SoundContext = createContext<SoundContextValue | null>(null);
export function useNotificationSound() { const value = useContext(SoundContext); if (!value) throw new Error('Missing notification sound provider'); return value; }
export function NotificationSoundProvider({ children }: PropsWithChildren) {
  const { user, getSessionGeneration, isCurrentSession } = useAuth();
  const socket = useRealtime();
  const [sound, setSoundState] = useState(true);
  const [ready, setReady] = useState(false);
  const enabled = useRef(true);
  const normalPlayer = useAudioPlayer(require('../../assets/foodguard/notification_normal.wav'));
  const criticalPlayer = useAudioPlayer(require('../../assets/foodguard/notification_critical.wav'));
  const lastNormal = useRef(0);
  const seenEvents = useRef(new Set<string>());
  useEffect(() => { seenEvents.current.clear(); }, [user?.id]);
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(soundKey).then(value => { if (active) { enabled.current = value !== 'false'; setSoundState(enabled.current); setReady(true); } }).catch(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => { const subscription = AppState.addEventListener('change', state => { if (state !== 'active') { normalPlayer.pause(); criticalPlayer.pause(); } }); return () => subscription.remove(); }, [normalPlayer, criticalPlayer]);
  const setSound = useCallback(async (value: boolean) => {
    if (value) {
      const notifications = await import('expo-notifications');
      await ensureNativeNotificationChannels();
      const permission = await notifications.requestPermissionsAsync();
      if (!permission.granted) throw new Error('Allow notifications in Android settings to hear notification sounds.');
    }
    await SecureStore.setItemAsync(soundKey, String(value));
    enabled.current = value; setSoundState(value);
    if (!value) { normalPlayer.pause(); criticalPlayer.pause(); }
  }, [normalPlayer, criticalPlayer]);
  useEffect(() => {
    if (!socket || !user || Platform.OS !== 'android') return;
    let active = true;
    const owner = user.id, generation = getSessionGeneration(), since = Date.now();
    const onNotification = (event: { eventId?: unknown; ownerId?: unknown; createdAt?: unknown; severity?: unknown }) => {
      if (!active || !enabled.current || AppState.currentState !== 'active' || !soundEventIsEligible(event, owner, since, Date.now()) || typeof event.eventId !== 'string' || seenEvents.current.has(event.eventId) || !isCurrentSession(owner, generation)) return;
      seenEvents.current.add(event.eventId); if (seenEvents.current.size > 500) seenEvents.current.delete(seenEvents.current.values().next().value!);
      void (async () => {
        const notifications = await import('expo-notifications');
        if (!active || !enabled.current || !isCurrentSession(owner, generation)) return;
        if (!(await notifications.getPermissionsAsync()).granted) return;
        if (!active || !enabled.current || !isCurrentSession(owner, generation) || AppState.currentState !== 'active') return;
        const critical = notificationTone(event.severity) === 'critical';
        if (!critical && Date.now() - lastNormal.current < 750) return;
        if (critical) normalPlayer.pause();
        lastNormal.current = Date.now();
        const player = critical ? criticalPlayer : normalPlayer;
        if (!player.isLoaded) return;
        if (!(await claimNativeNotificationSound(owner, event.eventId as string))) return;
        await player.seekTo(0);
        if (active && enabled.current && isCurrentSession(owner, generation) && AppState.currentState === 'active') player.play();
      })().catch(() => {});
    };
    socket.on('notification-created', onNotification);
    return () => { active = false; socket.off('notification-created', onNotification); normalPlayer.pause(); criticalPlayer.pause(); };
  }, [socket, user, getSessionGeneration, isCurrentSession, normalPlayer, criticalPlayer]);
  const value = useMemo(() => ({ sound, ready, setSound }), [sound, ready, setSound]);
  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}
