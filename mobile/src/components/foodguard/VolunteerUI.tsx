import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';
import { Switch } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { hideUnclaimedPickup } from '@/lib/volunteer-display';
import { Panel, Pending, s, useResource } from './DonorUI';
import { FoodDisplayCard } from './OrphanageFood';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, fonts } from '@/constants/native-theme';

export type VolunteerJob = { id: string; description?: string; category: string; quantity: string; unit: string; status: string; useBy: string; preparedAt?: string; pickupAddress?: string; pickupLocality?: string | null; foodTags?: string[]; distanceM?: number | null; photoId?: string | null; donorName?: string | null; availability?: string | null };
export function Availability({ onChanged, compact = false, dashboard = false }: { onChanged?: () => void; compact?: boolean; dashboard?: boolean }) {
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const profile = useResource(useCallback(() => request<{ data: { available: boolean } }>('/v1/me/profile'), [request]), true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function change(available: boolean) {
    setBusy(true); setError('');
    try { await request('/v1/volunteers/me/availability', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ available }) }); profile.replace({ data: { available } }); profile.retry(); onChanged?.(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update availability.'); }
    finally { setBusy(false); }
  }
  const location = <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/volunteer/profile', params: { section: 'profile' } })} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: '#15803d', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>Edit service location</Text></Pressable>;
  const toggle = !profile.value ? <Pending {...profile} /> : <View style={{ alignItems: 'center', flexDirection: 'row' }}><Switch accessibilityLabel="Available for deliveries" value={!!profile.value.data.available} disabled={busy} trackColor={{ false: '#a6b2aa', true: '#15803d' }} thumbColor="#fff" onValueChange={value => void change(value)} /><Text style={s.copy}>{profile.value.data.available ? 'Online' : 'Offline'}</Text></View>;
  if (dashboard) return <View style={{ borderRadius: 18, borderWidth: 1, borderColor: dark ? darkTheme.border : '#DDE2DD', backgroundColor: dark ? darkTheme.card : '#FFFFFF', padding: 14 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: profile.value?.data.available ? '#16C76B' : '#85878B' }} /><View style={{flex:1}}><Text style={{ fontFamily: fonts.bold, fontSize: 14, color: dark ? darkTheme.text : '#152019' }}>Volunteer availability</Text><Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/volunteer/profile', params: { section: 'profile' } })}><Text style={{fontFamily:fonts.regular,fontSize:11,color:dark?darkTheme.secondary:'#606B63'}}>Edit service location</Text></Pressable></View>{toggle}</View>{!!error && <Text style={s.error}>{error}</Text>}</View>;
  return <Panel>{compact ? <><Text style={s.heading}>Volunteer availability</Text><Text style={s.copy}>Nearby jobs use your registered service point.</Text><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderColor: '#dfe7df', paddingTop: 8 }}>{location}{toggle}</View></> : <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}><View style={{ flex: 1, gap: 6 }}><Text style={s.heading}>Volunteer availability</Text><Text style={s.copy}>Nearby jobs use your registered service point.</Text>{location}</View>{toggle}</View>}{!!error && <Text style={s.error}>{error}</Text>}</Panel>;
}
export function VolunteerCard({ job, onPress, actionTitle }: { job: VolunteerJob; onPress?: () => void; actionTitle?: string }) {
  return <FoodDisplayCard lot={job} onPress={onPress} actionTitle={actionTitle} hidePickup={hideUnclaimedPickup(job.status, job.availability)} />;
}
