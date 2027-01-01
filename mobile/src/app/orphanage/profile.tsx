import { foodAmount } from '@/lib/food-display';
import { Pressable, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';
import { StyleSheet, Switch } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useFoodguardAppearance } from '@/lib/appearance';
import { human, type Lot, type Page } from '@/components/foodguard/DonorUI';
import { useAuth } from '@/lib/auth';
import { Action, Heading, PageBody, Panel, Pending, s, useResource } from '@/components/foodguard/DonorUI';
import { ProfilePicture } from '@/components/foodguard/ProfilePicture';
import { AccountSettings } from '@/components/foodguard/AccountSettings';
import { LocationPicker, type ConfirmedLocation } from '@/components/foodguard/LocationPicker';
import { useWorkspaceUpdates } from '@/lib/workspace-updates';
import { donorProfileFieldErrors } from '@/lib/account-settings';
import { confirmedLocation } from '@/lib/registration-validation';

type ProfileData = { imageUrl?: string | null; displayName: string; address: string; adultContact: string; servicePoint: { lat: number; lng: number }; available?: boolean };

export default function Profile() { const [editing, setEditing] = useState(false); const { section } = useLocalSearchParams<{ section?: string }>(); return <AccountSettings key={section ?? 'account'} initialSection={section === 'profile' || section === 'location' || section === 'notifications' || section === 'privacy' || section === 'appearance' ? section : null} profileEditing={editing} onProfileEditingChange={setEditing} profile={<ProfileDetails onEditingChange={setEditing} />} />; }
function ProfileDetails({ onEditingChange }: { onEditingChange: (value: boolean) => void }) {
  const { request, user } = useAuth();
  const { refreshProfile } = useWorkspaceUpdates();
  const volunteer = user?.role === 'VOLUNTEER';
  const orphanage = user?.role === 'ORPHANAGE';
  const profile = useResource(useCallback(() => request<{ data: ProfileData }>('/v1/me/profile'), [request]));
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [location, setLocation] = useState<ConfirmedLocation | null>(null);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [validation, setValidation] = useState<{ displayName?: string; adultContact?: string }>({});
  const p = profile.value?.data;
  const save = async () => {
    if (busy) return;
    if (user?.role === 'DONOR') {
      const issues = donorProfileFieldErrors(name, contact);
      setValidation(issues);
      if (Object.keys(issues).length || !confirmedLocation(location)) { if (!confirmedLocation(location)) setError('Confirm a service location before saving.'); return; }
    }
    if (!name.trim() || !contact.trim() || !location) return;
    setBusy(true); setError(''); setMessage('');
    try { await request('/v1/me/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: name.trim(), adultContact: contact.trim(), address: location.address, servicePoint: location.point, ...(volunteer ? { available } : {}) }) }); setEditing(false); onEditingChange(false); setMessage('Profile updated.'); profile.retry(); refreshProfile(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update profile.'); }
    finally { setBusy(false); }
  };
  const startEditing = () => { if (!p) return; setValidation({}); setError(''); setName(p.displayName); setContact(p.adultContact); setAvailable(!!p.available); setLocation(p.servicePoint && p.address ? { point: p.servicePoint, address: p.address } : null); setEditing(true); onEditingChange(true); };
  return <PageBody>{user?.role !== 'DONOR' && <Heading title={editing ? 'Edit profile' : 'My Profile'} subtitle="Manage your account details." />}{!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}{!!message && <Text style={s.copy}>{message}</Text>}{!p ? <Pending {...profile} /> : editing ? <Panel title="Edit profile">{user?.role === 'DONOR' && <Text style={s.copy}>Update your profile details and service location.</Text>}<ProfilePicture name={p.displayName} hasImage={!!p.imageUrl} onChanged={updated => { if (updated) profile.replace(updated); else profile.retry(); }} webInitials={user?.role === 'DONOR'} donorStyle={user?.role === 'DONOR'} size={user?.role === 'DONOR' ? 64 : 72} /><Text style={s.copy}>{orphanage ? 'Organization name' : 'Display name'}</Text><TextInput style={s.input} value={name} maxLength={160} onChangeText={value => { setName(value); setValidation(previous => ({ ...previous, displayName: undefined })); }} accessibilityLabel={orphanage ? 'Organization name' : 'Display name'} />{!!validation.displayName && <Text accessibilityRole="alert" style={s.error}>{validation.displayName}</Text>}<Text style={s.copy}>Mobile number</Text>{user?.role === 'DONOR' ? <View style={{ ...s.input, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text style={s.copy}>{'\ud83c\uddee\ud83c\uddf3'} +91</Text><TextInput style={{ flex: 1, color: '#172b20', fontFamily: 'Inter-Regular', minHeight: 46 }} value={contact.startsWith('+91') ? contact.slice(3) : contact} onChangeText={value => { setContact((contact.startsWith('+91') ? '+91' : '') + value.replace(/\D/g, '').slice(0, 10)); setValidation(previous => ({ ...previous, adultContact: undefined })); }} keyboardType="phone-pad" maxLength={10} accessibilityLabel="Mobile number" /></View> : <TextInput style={s.input} value={contact} onChangeText={value => { setContact(value); setValidation(previous => ({ ...previous, adultContact: undefined })); }} keyboardType="phone-pad" accessibilityLabel="Mobile number" />}{!!validation.adultContact && <Text accessibilityRole="alert" style={s.error}>{validation.adultContact}</Text>}{user?.role === 'DONOR' && <><Text style={s.copy}>To share your phone number during assigned deliveries, enable contact sharing in Settings &gt; Privacy.</Text><Text style={s.copy}>This is your default pickup address. Each donation keeps its own pickup address; editing a donation does not update your profile.</Text></>}<LocationPicker value={location} onChange={setLocation} compact={user?.role === 'DONOR'} label={volunteer ? 'Address & service area' : 'Address & location'} />{volunteer && <><Text style={s.copy}>Available to volunteer</Text><Switch accessibilityLabel="Available to volunteer" value={available} disabled={busy} onValueChange={setAvailable} /></>}<Action title={busy ? 'Saving\u2026' : user?.role === 'DONOR' ? 'Save profile' : 'Save changes'} disabled={busy || (user?.role !== 'DONOR' && (!name.trim() || !contact.trim() || !location))} onPress={() => void save()} /><Action title="Cancel" disabled={busy} onPress={() => { setEditing(false); onEditingChange(false); }} /></Panel> : user?.role === 'DONOR' ? <DonorProfileView profile={p} onEdit={startEditing} onChanged={profile.retry} /> : <><Panel title={orphanage ? 'Organization information' : 'Personal information'}><ProfilePicture name={p.displayName} hasImage={!!p.imageUrl} onChanged={profile.retry} editable={false} /><Text style={s.copy}>{orphanage ? 'Organization name' : 'Display name'}</Text><Text style={s.heading}>{p.displayName}</Text><Text style={s.copy}>Role: {volunteer ? 'Volunteer' : orphanage ? 'Orphanage' : 'Donor'}</Text></Panel><Panel title="Contact information"><Text style={s.copy}>Mobile number</Text><Text style={s.heading}>{p.adultContact}</Text></Panel><Panel title={volunteer ? 'Address & service area' : 'Address & location'}><Text style={s.copy}>{p.address || 'Not provided'}</Text><Action title="Edit profile" onPress={() => { setName(p.displayName); setContact(p.adultContact); setAvailable(!!p.available); setLocation(p.servicePoint && p.address ? { point: p.servicePoint, address: p.address } : null); setEditing(true); }} /></Panel></>}
  </PageBody>;
}


type DonorTotal = { status: string; lots: number };
function DonorProfileView({ profile, onEdit, onChanged }: { profile: ProfileData; onEdit: () => void; onChanged: () => void }) {
  const { request, user } = useAuth();
  const { dark } = useFoodguardAppearance();
  const account = useResource(useCallback(() => request<{ data: { email: string } }>('/v1/me'), [request]), true);
  const colors = { backgroundColor: dark ? '#121412' : '#fff', borderColor: dark ? '#303630' : '#e1e8e2' };
  const title = { color: dark ? '#f0f4f1' : '#203a2b' };
  const muted = { color: dark ? '#a6b2aa' : '#52665a' };
  const edit = (label: string) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onEdit} style={[profileStyles.edit, colors]}><Text style={[profileStyles.editText, muted]}>Edit</Text><Feather name="edit-2" size={15} color={dark ? '#a0e5b7' : '#4e6656'} /></Pressable>;
  const row = (label: string, value: string) => <View style={profileStyles.detail}><Text style={[profileStyles.label, muted]}>{label}</Text><Text style={[profileStyles.value, title]}>{value}</Text></View>;
  const card = (heading: string, body: React.ReactNode, label: string) => <View style={[profileStyles.card, colors]}><View style={profileStyles.cardHeader}><Text style={[profileStyles.cardTitle, title]}>{heading}</Text>{edit(label)}</View>{body}</View>;
  return <>
    <View style={[profileStyles.card, colors]}><View style={profileStyles.cardHeader}><ProfilePicture name={profile.displayName} hasImage={!!profile.imageUrl} onChanged={onChanged} editable={false} size={48} webInitials />{edit('Edit profile')}</View><Text style={[profileStyles.name, title]}>{profile.displayName}</Text><Text style={[profileStyles.role, muted]}>Donor</Text><Text style={[profileStyles.address, muted]}>{profile.address || 'Address not provided'}</Text></View>
    {card('Personal information', <>{row('Display name', profile.displayName)}{row('Role', 'Donor')}</>, 'Edit personal information')}
    {card('Contact information', <>{row('Mobile number', profile.adultContact)}{row('Email address', account.value?.data.email ?? (account.error ? 'Unavailable' : 'Loading\u2026'))}{!!account.error && <Action title="Retry" onPress={account.retry} />}</>, 'Edit contact information')}
    {card('Pickup location', row('Address', profile.address || 'Not provided'), 'Edit address')}
    {user && user.approval !== 'SUSPENDED' && (user.operational ?? (user.approval === 'APPROVED' || (user.approval === 'PENDING' && user.verified))) && <DonorActivity />}
  </>;
}
function DonorActivity() {
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const totals = useResource(useCallback(() => request<{ data: DonorTotal[] }>('/v1/donations/summary'), [request]), true);
  const recent = useResource(useCallback(() => request<Page<Lot>>('/v1/donations?limit=3'), [request]), true);
  const colors = { backgroundColor: dark ? '#121412' : '#fff', borderColor: dark ? '#303630' : '#e1e8e2' };
  const title = { color: dark ? '#f0f4f1' : '#203a2b' };
  const muted = { color: dark ? '#a6b2aa' : '#52665a' };
  return <View style={[profileStyles.card, colors]}><View style={profileStyles.cardHeader}><View style={profileStyles.activityTitle}><Feather name="activity" size={21} color={dark ? '#f0f4f1' : '#24603d'} /><Text style={[profileStyles.cardTitle, title]}>Donation history</Text></View><Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/donor/history', params: { view: 'history' } })}><Text style={[profileStyles.viewAll, { color: dark ? '#a0e5b7' : '#276143' }]}>View all</Text></Pressable></View>
      {!totals.value ? <Pending {...totals} /> : <View style={profileStyles.totals}>{[['Donations posted', totals.value.data.reduce((n, item) => n + item.lots, 0)], ['Distributed donations', totals.value.data.filter(item => item.status === 'DISTRIBUTED').reduce((n, item) => n + item.lots, 0)]].map(([label, number]) => <View key={String(label)} style={[profileStyles.total, { backgroundColor: dark ? '#252a25' : '#f5f8f5' }]}><Text style={[profileStyles.totalNumber, title]}>{number}</Text><Text style={[profileStyles.label, muted]}>{label}</Text></View>)}</View>}
      {!recent.value ? <Pending {...recent} /> : recent.value.data.length ? recent.value.data.slice(0, 3).map(item => <View key={item.id} style={[profileStyles.history, { borderBottomColor: dark ? '#303630' : '#edf1ed' }]}><Text style={[profileStyles.value, title]}>{item.description}</Text><Text style={[profileStyles.label, muted]}>{foodAmount(item.quantity, item.unit)} {'\u00b7'} {human(item.status)}</Text></View>) : <Text style={[profileStyles.value, title]}>No donations yet.</Text>}
    </View>;
}

const profileStyles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { fontFamily: 'Jakarta-Bold', fontSize: 15, flexShrink: 1 },
  name: { fontFamily: 'Jakarta-Bold', fontSize: 16 }, role: { fontFamily: 'Inter-Regular', fontSize: 13 }, address: { fontFamily: 'Inter-Regular', fontSize: 13, lineHeight: 20 },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 999, minHeight: 44, paddingHorizontal: 13 }, editText: { fontFamily: 'Inter-Regular', fontSize: 13 },
  detail: { gap: 4 }, label: { fontFamily: 'Inter-Regular', fontSize: 12, lineHeight: 19 }, value: { fontFamily: 'Inter-Regular', fontSize: 14, lineHeight: 21 },
  activityTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }, viewAll: { fontFamily: 'Inter-Regular', fontSize: 14, textDecorationLine: 'underline' }, totals: { flexDirection: 'row', gap: 10 }, total: { flex: 1, padding: 12, borderRadius: 10, gap: 6 }, totalNumber: { fontFamily: 'Inter-SemiBold', fontSize: 22 }, history: { gap: 6, paddingVertical: 8, borderBottomWidth: 1 },
});
