import { foodDate } from '@/lib/food-display';
import { Pressable, SafeAreaView, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';
import { Alert } from '@/components/foodguard/ThemedAlert';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { WorkspaceShell } from '@/components/foodguard/WorkspaceShell';
import { Redirect, router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { apiRoot } from '@/lib/api';
import { passwordError } from '@/lib/registration-validation';
import { visibleAccountSessions } from '@/lib/account-settings';
import { Action, Heading, PageBody, Panel, Pending, human, s, useResource } from '@/components/foodguard/DonorUI';

type SessionRow = { id: string; current: boolean; userAgent: string | null; lastActivityAt: string | null; expiresAt: string };
function name(agent: string | null) {
  if (!agent) return 'Device information unavailable';
  const platform = /Android/i.test(agent) ? 'Android' : /iPhone|iPad/i.test(agent) ? 'iOS' : /Windows/i.test(agent) ? 'Windows' : /Macintosh/i.test(agent) ? 'macOS' : /Linux/i.test(agent) ? 'Linux' : 'Unknown device';
  return /Firefox/i.test(agent) ? 'Firefox · ' + platform : /Edg\//i.test(agent) ? 'Edge · ' + platform : /Chrome/i.test(agent) ? 'Chrome · ' + platform : platform;
}
export default function Security() {
  const { user, request, logout } = useAuth();
  const { dark } = useFoodguardAppearance();
  const blocked = user?.role === 'ADMIN' && /\.trycloudflare\.com$/i.test(new URL(apiRoot()).hostname);
  const sessions = useResource(useCallback(() => user && !blocked ? request<{ data: SessionRow[] }>('/v1/me/sessions') : Promise.resolve(undefined), [request, user, blocked]));
  const [selected, setSelected] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false), [current, setCurrent] = useState(''), [next, setNext] = useState('');
  const revoke = async () => {
    if (!selected || busy || blocked) return; setBusy(true); setError(''); setNotice('');
    try { await request('/v1/me/sessions/' + encodeURIComponent(selected), { method: 'DELETE' }); setSelected(null); setNotice('Session revoked.'); sessions.retry(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to revoke session.'); }
    finally { setBusy(false); }
  };
  const changePassword = async () => {
    if (busy || blocked) return;
    if (user?.role === 'DONOR') { const issue = !current ? 'Enter your current password.' : passwordError(next); if (issue) { setError(issue); return; } }
    if (!current || !next) return; setBusy(true); setError('');
    try {
      await request('/v1/me/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: current, newPassword: next }) });
      setCurrent(''); setNext('');
      const signedOut = logout(); router.replace('/login');
      try { await signedOut; Alert.alert('Password changed', 'You have been signed out of all sessions.'); }
      catch { Alert.alert('Password changed', 'The server revoked your sessions, but this device could not clear its stored sign-in.'); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to change password.'); }
    finally { setBusy(false); }
  };
  if (!user) return <Redirect href="/login" />;
  const content = <PageBody>{user.role === 'DONOR' ? <Pressable accessibilityRole="button" accessibilityLabel="Back to account settings" onPress={() => router.back()} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}><Feather name="arrow-left" size={20} color="#52665a" /><Text style={{ ...s.heading, fontSize: 20 }}>Security</Text></Pressable> : <><Action title="Back to account settings" onPress={() => router.back()} /><Heading title="Security" subtitle="Account & security" /></>}{blocked ? <Panel><Text style={s.copy}>Administrator account security requires a trusted local HTTPS connection.</Text></Panel> : <>{user.role === 'DONOR' ? <Panel><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Feather name="shield" size={19} color="#52665a" /><Text style={{ ...s.heading, fontSize: 15 }}>Account & security</Text></View><Text style={{ ...s.copy, fontSize: 12 }}>Account status</Text><Text style={s.copy}>{human(user.approval)}</Text><Text style={{ ...s.copy, fontSize: 12 }}>Email verification</Text><Text style={s.copy}>{user.verified ? 'Verified' : 'Pending'}</Text><Text style={{ ...s.copy, fontSize: 12 }}>Password</Text><Pressable accessibilityRole="link" onPress={() => { setPasswordOpen(!passwordOpen); setError(''); }}><Text style={{ ...s.copy, color: '#176239', textDecorationLine: 'underline' }}>Change password</Text></Pressable></Panel> : <Panel title="Account & security"><Text style={s.copy}>Account status · {human(user.approval)}</Text><Text style={s.copy}>{user.role === 'ADMIN' ? 'Access · Administrator' : 'Email verification · ' + (user.verified ? 'Verified' : 'Pending')}</Text><Action title="Change password" onPress={() => { setPasswordOpen(!passwordOpen); setError(''); }} /></Panel>}{passwordOpen && <Panel title="Change password"><Text style={s.copy}>Changing your password signs you out of all sessions.</Text><Text style={s.copy}>Current password</Text><TextInput style={s.input} secureTextEntry autoCapitalize="none" autoComplete="current-password" value={current} onChangeText={setCurrent} accessibilityLabel="Current password" />{user.role === 'DONOR' && <Pressable accessibilityRole="link" onPress={() => router.push('/forgot-password')}><Text style={{ ...s.copy, textDecorationLine: 'underline' }}>Forgot password?</Text></Pressable>}<Text style={s.copy}>New password</Text><TextInput style={s.input} secureTextEntry autoCapitalize="none" autoComplete="new-password" value={next} onChangeText={setNext} accessibilityLabel="New password" /><Text style={s.copy}>Create a strong, mixed-character password.</Text>{user.role === 'ADMIN' && <Text style={s.copy}>Forgot your password? Contact an administrator for password provisioning.</Text>}<Action title={busy ? 'Changing password…' : 'Change password and sign out'} disabled={busy || (user.role !== 'DONOR' && (!current || !next))} onPress={() => void changePassword()} /><Action title="Cancel" disabled={busy} onPress={() => { setPasswordOpen(false); setCurrent(''); setNext(''); }} /></Panel>}<Panel title="Active sessions"><Text style={s.copy}>Device details come from the client at sign-in. Older sessions may have no device or activity information.</Text>{!sessions.value ? <Pending {...sessions} /> : sessions.value.data.length ? <>{visibleAccountSessions(sessions.value.data, user.role === 'DONOR' && !expanded).map(row => <View key={row.id} style={{ gap: 6, borderBottomWidth: 1, borderColor: '#e3eadf', paddingVertical: 12 }}><Text style={s.heading}>{row.current ? 'This device · Current session' : name(row.userAgent)}</Text><Text style={s.copy}>Last activity: {row.lastActivityAt ? foodDate(row.lastActivityAt) : 'Unavailable'}</Text><Text style={s.copy}>Expires {foodDate(row.expiresAt)}</Text>{!row.current && (selected === row.id ? <View style={s.row}><Action title="Confirm revoke" disabled={busy} onPress={() => void revoke()} /><Action title="Cancel" disabled={busy} onPress={() => setSelected(null)} /></View> : <Action title="Revoke" disabled={busy} onPress={() => setSelected(row.id)} />)}</View>)}{user.role === 'DONOR' && sessions.value.data.length > 5 && <Action title={expanded ? 'Show fewer sessions' : `Show all ${sessions.value.data.length} sessions`} onPress={() => setExpanded(!expanded)} />}{sessions.value.data.some(row => !row.current) && (selected === 'others' ? <View style={s.row}><Action title="Confirm sign out other sessions" disabled={busy} onPress={() => void revoke()} /><Action title="Cancel" disabled={busy} onPress={() => setSelected(null)} /></View> : <Action title="Sign out all other sessions" disabled={busy} onPress={() => setSelected('others')} />)}</> : <Text style={s.copy}>No active sessions.</Text>}</Panel>{!!notice && <Text style={s.copy}>{notice}</Text>}{!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}</>}</PageBody>;
  return user.role === 'DONOR' ? <WorkspaceShell role="DONOR">{content}</WorkspaceShell> : <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#f7f9f5' }}><StatusBar style={dark ? 'light' : 'dark'} />{content}</SafeAreaView>;
}
