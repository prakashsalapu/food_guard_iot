import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Alert } from '@/components/foodguard/ThemedAlert';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Redirect, router } from 'expo-router';
import { AuthLayout, OtpCode } from '@/components/foodguard/AuthAppearance';
import { useAuth } from '@/lib/auth';
import { requiresEmailVerification } from '@/lib/launch-state';

export default function VerifyEmail() {
  const { user, request, restore, logout, error } = useAuth();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);
  if (!user) return <Redirect href="/login" />;
  if (user.policyAccepted === false && user.role !== 'ADMIN') return <Redirect href="/workspace" />;
  if (!requiresEmailVerification(user)) return <Redirect href="/" />;
  const send = async () => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setFailed(false); setMessage(''); setInvalid(false);
    try {
      await request('/v1/auth/native/account/email-verification/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setSent(true); setCode(''); setMessage('A code was sent to your account email.');
    } catch (failure) { setFailed(true); setMessage(failure instanceof Error ? failure.message : 'Could not send a code.'); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const verify = async () => {
    if (inFlight.current || !/^\d{6}$/.test(code)) return;
    inFlight.current = true; setBusy(true); setFailed(false); setMessage(''); setInvalid(false);
    try {
      await request('/v1/auth/native/account/email-verification/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      setCode(''); await restore();
    } catch (failure) { setFailed(true); setInvalid(true); setMessage(failure instanceof Error ? failure.message : 'Could not verify the code.'); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <AuthLayout title="Verify your email" description="Confirm your email address to continue to your FoodGuard account." showBack={false}>
    {sent && <><OtpCode value={code} onChange={value => { setCode(value); setInvalid(false); }} busy={busy} error={invalid ? message : undefined} /><Text style={styles.hint}>Enter the 6-digit code sent to your account email.</Text></>}
    <Pressable accessibilityRole="button" disabled={busy || (sent && code.length !== 6)} onPress={() => { void (sent ? verify() : send()); }} style={[styles.primary, (busy || (sent && code.length !== 6)) && styles.disabled]}><Text style={styles.primaryText}>{busy ? sent ? 'Please wait…' : 'Sending code…' : sent ? 'Verify and continue' : 'Send verification code'}</Text></Pressable>
    {sent && <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void send(); }} style={styles.resend}><Text style={styles.link}>Resend code</Text></Pressable>}
    {!!message && !invalid && <Text accessibilityRole="alert" style={failed ? styles.error : styles.message}>{message}</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={styles.footer}><Text style={styles.hint}>Wrong account?</Text><Pressable accessibilityRole="button" disabled={busy} onPress={() => { const result = logout(); router.replace('/login'); void result.then(status => { if (status === 'local-only') Alert.alert('Signed out on this device', 'The server session could not be revoked.'); }).catch(failure => Alert.alert('Sign out incomplete', failure instanceof Error ? failure.message : 'Could not clear stored credentials.')); }}><Text style={styles.link}>Sign out</Text></Pressable></View>
  </AuthLayout>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#eaf3eb' }, content: { flexGrow: 1, justifyContent: 'center', padding: 16 }, window: { width: '100%', maxWidth: 460, alignSelf: 'center', paddingHorizontal: 24, paddingVertical: 26, borderWidth: 1, borderColor: '#dce9dd', borderRadius: 22, backgroundColor: '#fff', gap: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, brandIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#e6f5e7', alignItems: 'center', justifyContent: 'center' }, brandText: { fontFamily: 'Jakarta-Bold', fontSize: 17, color: '#155b34' },
  icon: { width: 62, height: 62, marginTop: 28, borderRadius: 18, backgroundColor: '#e9f6e9', alignItems: 'center', justifyContent: 'center' }, eyebrow: { marginTop: 17, color: '#188049', fontFamily: 'Inter-SemiBold', fontSize: 11, letterSpacing: 1.3 }, heading: { fontSize: 30, lineHeight: 36, letterSpacing: -1.2, color: '#173b2a' }, description: { marginTop: 4, marginBottom: 20, color: '#607267', fontSize: 15, lineHeight: 24 },
  hint: { color: '#718478', fontSize: 13, lineHeight: 20 }, primary: { minHeight: 50, borderRadius: 11, backgroundColor: '#168047', justifyContent: 'center', alignItems: 'center', marginTop: 8 }, primaryText: { color: '#fff', fontFamily: 'Inter-SemiBold', fontSize: 14 }, disabled: { opacity: 0.6 }, resend: { alignSelf: 'center', padding: 10 }, link: { color: '#157441', fontFamily: 'Inter-SemiBold', fontSize: 13 }, message: { color: '#315b40', padding: 12, backgroundColor: '#f1f7f0', borderRadius: 10 }, error: { color: '#b91c1c', padding: 12, backgroundColor: '#fef2f2', borderRadius: 10 }, footer: { marginTop: 20, paddingTop: 20, borderTopWidth: 1, borderColor: '#edf1ec', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
});
