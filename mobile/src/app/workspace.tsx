import { SafeAreaView, Text, Pressable as NativePressable, ScrollView as NativeScrollView, Text as NativeText, View as NativeView } from '@/components/foodguard/ThemedNative';
import { useRef, useState } from 'react';
import { Linking } from 'react-native';
import { Alert } from '@/components/foodguard/ThemedAlert';
import { Redirect, router } from 'expo-router';
import { Action, PageBody, Panel, SignOut, s } from '@/components/foodguard/DonorUI';
import { useAuth } from '@/lib/auth';
import { canEnterRoleWorkspace, requiresEmailVerification } from '@/lib/launch-state';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme } from '@/constants/native-theme';

export default function Workspace() {
  const { user, request, restore, logout, error } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [checking, setChecking] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  if (!user || canEnterRoleWorkspace(user)) return <Redirect href="/" />;
  const policyRequired = user.role !== 'ADMIN' && user.policyAccepted === false;
  if (!policyRequired && requiresEmailVerification(user)) return <Redirect href="/verify-email" />;
  if (policyRequired) {
    const foreground = dark ? '#f0f4f1' : '#172b24';
    return <NativeView style={{ flex: 1, backgroundColor: dark ? '#0C0D0E' : '#f8faf9' }}><NativeScrollView screenBackground contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 80, paddingBottom: 32 }}><NativeView style={{ alignSelf: 'center', width: '100%', maxWidth: 544, padding: 20, borderWidth: 1, borderRadius: 12, borderColor: dark ? '#26352F' : '#d9e3de', backgroundColor: dark ? darkTheme.card : '#fff' }}>
      <NativeText accessibilityRole="header" style={{ color: foreground, fontSize: 26.4, lineHeight: 34, fontWeight: '700', letterSpacing: -0.66 }}>Privacy Policy and Terms of Service</NativeText>
      <NativeView style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: 14, marginBottom: 12 }}><NativePressable accessibilityRole="checkbox" accessibilityLabel="Agree to terms and acknowledge privacy policy" accessibilityState={{ checked: accepted }} onPress={() => setAccepted(value => !value)} style={{ width: 17, height: 17, marginTop: 1, borderWidth: 1.5, borderRadius: 4, borderColor: accepted ? '#15552f' : '#53745f', backgroundColor: accepted ? '#15552f' : '#fff', alignItems: 'center', justifyContent: 'center' }}><NativeText style={{ color: '#fff', fontSize: 12, lineHeight: 15 }}>{accepted ? '✓' : ''}</NativeText></NativePressable><NativeText style={{ flex: 1, color: dark ? foreground : '#52665a', fontSize: 13, lineHeight: 19.5 }}>I agree to FoodGuard&apos;s <NativeText style={{ color: '#047857', textDecorationLine: 'underline' }} onPress={() => { void Linking.openURL('https://food-guard-iot.vercel.app/terms'); }}>Terms of Service</NativeText> and acknowledge the <NativeText style={{ color: '#047857', textDecorationLine: 'underline' }} onPress={() => { void Linking.openURL('https://food-guard-iot.vercel.app/privacy'); }}>Privacy Policy</NativeText>.</NativeText></NativeView>
      <NativePressable accessibilityRole="button" disabled={!accepted || checking} onPress={() => { if (pending.current || !accepted) return; pending.current = true; setChecking(true); setMessage(''); void request('/v1/auth/native/account/policy-acceptance', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ policyAccepted: true }) }).then(() => restore()).catch(failure => setMessage(failure instanceof Error ? failure.message : 'Unable to save your acceptance.')).finally(() => { pending.current = false; setChecking(false); }); }} style={{ alignSelf: 'flex-start', minHeight: 45, paddingHorizontal: 16, borderRadius: 6, justifyContent: 'center', backgroundColor: '#047857', opacity: !accepted || checking ? 0.6 : 1 }}><NativeText style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>{checking ? 'Please wait…' : 'Continue'}</NativeText></NativePressable>
      {!!message && <NativeText accessibilityRole="alert" style={s.error}>{message}</NativeText>}{!!error && <NativeText accessibilityRole="alert" style={s.error}>{error}</NativeText>}
      <NativePressable accessibilityRole="button" onPress={() => { const result = logout(); router.replace('/login'); void result.then(status => { if (status === 'local-only') Alert.alert('Signed out on this device', 'The server session could not be revoked.'); }).catch(failure => Alert.alert('Sign out incomplete', failure instanceof Error ? failure.message : 'Could not clear stored credentials.')); }} style={{ alignSelf: 'flex-start', paddingTop: 4 }}><NativeText style={{ color: foreground, fontSize: 16, lineHeight: 29 }}>Sign out</NativeText></NativePressable>
    </NativeView></NativeScrollView></NativeView>;
  }
  const title = user.approval === 'SUSPENDED' ? 'Account suspended' : 'Email verification pending';
  return <SafeAreaView style={{ flex: 1 }}><PageBody><Panel>
    <Text style={s.kicker}>ACCOUNT STATUS</Text>
    <Text accessibilityRole="header" style={s.title}>{title}</Text>
    <Text style={s.copy}>Email: {user.verified ? 'Verified' : 'Verification pending'}</Text>
    <Text style={s.copy}>This account cannot access its dashboard. Check its status or contact an administrator.</Text>
    <Action title={checking ? 'Checking…' : 'Check account status'} disabled={checking} onPress={() => { setChecking(true); void restore().finally(() => setChecking(false)); }} />
    {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <SignOut />
  </Panel></PageBody></SafeAreaView>;
}
