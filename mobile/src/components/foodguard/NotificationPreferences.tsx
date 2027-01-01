import { Text, View } from '@/components/foodguard/ThemedNative';
import { useEffect, useState } from 'react';
import { Platform, Switch } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '@/lib/auth';
import { apiRoot } from '@/lib/api';
import { useNotificationSound } from '@/lib/notification-sound';
import { Panel, s } from './DonorUI';
import { ensureNativeNotificationChannels } from '@/lib/native-notifications';

const tokenKey = 'foodguard.push.device.v1';
type Stored = { owner: string; token: string };
export function NotificationPreferences() {
  const { user, request, getSessionGeneration, isCurrentSession } = useAuth();
  const { sound, ready, setSound } = useNotificationSound();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  let adminTunnel = false;
  try { adminTunnel = user?.role === 'ADMIN' && /\.trycloudflare\.com$/i.test(new URL(apiRoot()).hostname); } catch { adminTunnel = true; }
  const supported = Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient && !adminTunnel;
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(tokenKey).then(stored => {
      if (!active) return;
      try { const parsed = stored ? JSON.parse(stored) as Stored : null; setEnabled(!!parsed && parsed.owner === user?.id && !!parsed.token); } catch { setEnabled(false); }
    }).catch(() => { if (active) setMessage('Unable to load device preferences.'); });
    return () => { active = false; };
  }, [user?.id]);
  const togglePush = async (value: boolean) => {
    if (!user || busy) return;
    setBusy(true); setMessage('');
    const generation = getSessionGeneration();
    try {
      if (value) {
        if (!supported) throw new Error('Push registration requires a trusted connection and an Android development build configured with Firebase.');
        const notifications = await import('expo-notifications');
        await ensureNativeNotificationChannels();
        const permission = await notifications.requestPermissionsAsync();
        if (!permission.granted) throw new Error('Allow notifications in Android settings to enable push notifications.');
        const nativeToken = await notifications.getDevicePushTokenAsync();
        if (nativeToken.type !== 'android' || typeof nativeToken.data !== 'string') throw new Error('Unable to obtain an Android device token.');
        await request('/v1/notifications/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: nativeToken.data }) });
        if (!isCurrentSession(user.id, generation)) throw new Error('Your session changed. Please try again.');
        await SecureStore.setItemAsync(tokenKey, JSON.stringify({ owner: user.id, token: nativeToken.data }));
        if (!isCurrentSession(user.id, generation)) { await SecureStore.deleteItemAsync(tokenKey); throw new Error('Your session changed. Please try again.'); }
        setEnabled(true); setMessage('Push registration saved on this device.');
      } else {
        const raw = await SecureStore.getItemAsync(tokenKey);
        const stored = raw ? JSON.parse(raw) as Stored : null;
        if (stored?.owner === user.id && stored.token) await request('/v1/notifications/devices', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: stored.token }) });
        await SecureStore.deleteItemAsync(tokenKey); setEnabled(false); setMessage('Push registration removed from this device.');
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Unable to update notifications.'); }
    finally { setBusy(false); }
  };
  return <Panel title="Notification preferences"><Text style={s.copy}>Manage notifications on this device.</Text><View style={{flexDirection:'row',alignItems:'center',gap:12}}><Text style={[s.copy,{flex:1}]}>Push notifications{!supported ? ' (unavailable on this device)' : ''}</Text><Switch accessibilityLabel="Push notifications on this device" value={enabled} disabled={busy || (!supported && !enabled)} onValueChange={value=>void togglePush(value)}/></View><View style={{flexDirection:'row',alignItems:'center',gap:12}}><View style={{flex:1}}><Text style={{fontFamily:'Inter-SemiBold',color:'#172b20'}}>Notification sound</Text><Text style={s.copy}>Play a sound for new updates while FoodGuard is open.</Text></View><Switch accessibilityLabel="Notification sound" value={sound} disabled={busy || !ready} onValueChange={value => { setBusy(true); setMessage(''); void setSound(value).then(() => setMessage(value ? 'Notification sound enabled on this device.' : 'Notification sound disabled on this device.')).catch(error => setMessage(error instanceof Error ? error.message : 'Unable to save notification sound.')).finally(() => setBusy(false)); }}/></View>{!!message && <Text accessibilityRole="alert" style={s.copy}>{message}</Text>}</Panel>;
}
