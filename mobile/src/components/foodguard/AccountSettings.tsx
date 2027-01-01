import { useCallback, useState, type ReactNode } from 'react';
import { BackHandler, Switch } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { AppearanceSettings } from '@/components/foodguard/AppearanceSettings';
import { NotificationPreferences } from '@/components/foodguard/NotificationPreferences';
import { PageBody, Panel, Pending, s, useResource } from '@/components/foodguard/DonorUI';
import { useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { accountSettingsSections as sections } from '@/lib/account-settings';
import { rememberProfileOrigin } from '@/lib/profile-return';
import { SavedLocation } from './SavedLocation';

type Section = 'profile' | 'notifications' | 'privacy' | 'appearance' | 'location';

function PrivacySettings() {
  const { request } = useAuth();
  const consent = useResource(useCallback(() => request<{ data: { consent: boolean } }>('/v1/me/contact-consent'), [request]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = async (value: boolean) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await request('/v1/me/contact-consent', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: value }) }); consent.retry(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update contact sharing.'); }
    finally { setBusy(false); }
  };
  return <Panel title="Privacy settings"><Text style={s.copy}>Manage how your contact information is shared.</Text>{!consent.value ? <Pending {...consent} /> : <><Text style={s.copy}>I agree to share my phone number for calls and WhatsApp with authorized participants during active deliveries.</Text><Switch accessibilityLabel="Share contact during active deliveries" value={consent.value.data.consent} disabled={busy} onValueChange={value => void change(value)} /></>}{!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}</Panel>;
}

export function AccountSettings({ profile, profileEditing = false, onProfileEditingChange, initialSection = null }: { profile: ReactNode; profileEditing?: boolean; onProfileEditingChange?: (value: boolean) => void; initialSection?: Section | null }) {
  const { user } = useAuth();
  const { dark } = useFoodguardAppearance();
  const section = initialSection;
  const backToProfile = useCallback(() => {
    onProfileEditingChange?.(false);
    if (router.canGoBack()) router.back();
    else if (user?.role) router.replace(('/' + user.role.toLowerCase()) as Href);
  }, [onProfileEditingChange, user]);
  useFocusEffect(useCallback(() => {
    if (!section) {
      if (user?.role) {
        const home = '/' + user.role.toLowerCase();
        rememberProfileOrigin(home);
        router.replace(home as Href);
      }
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { backToProfile(); return true; });
    return () => subscription.remove();
  }, [section, backToProfile, user]));
  const label = section === 'location' ? 'Saved Location' : sections.find(item => item.id === section)?.label;
  const back = <Pressable accessibilityRole="button" accessibilityLabel="Back to account settings" onPress={backToProfile} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}><Feather name="arrow-left" size={20} color={dark ? "#a6b2aa" : "#275b3b"} /><Text style={s.heading}>{label}</Text></Pressable>;
  if (section === 'profile') return <View style={{ flex: 1 }}>{!(user?.role === 'DONOR' && profileEditing) && <View style={{ paddingHorizontal: 16 }}>{back}</View>}{profile}</View>;
  if (section) return <PageBody>{back}{section === 'location' ? <SavedLocation /> : section === 'notifications' ? <NotificationPreferences /> : section === 'privacy' ? <PrivacySettings /> : <AppearanceSettings />}</PageBody>;
  return null;
}
