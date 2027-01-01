import { InlineSelect } from '@/components/foodguard/InlineSelect';
import { foodDate } from '@/lib/food-display';
import { Pressable, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';
import { Modal } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useAuth } from '@/lib/auth';
import { Action, PageBody, Panel, Pending, human, s, useResource } from '@/components/foodguard/DonorUI';

type Account = { id: string; email: string; displayName: string | null; role: string; approval: string; verified: boolean; available: boolean; createdAt: string; lastLogin?: string | null };
type List = { data: Account[]; nextCursor: string | null };
type Summary = { total: number; active: number; suspended: number; newThisWeek: number };
export function AdminSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <InlineSelect label={label} value={value} options={options.map(([value,label]) => ({value,label}))} onChange={onChange} emphasized />;
}
export function AdminSearchButton({ onPress }: { onPress: () => void }) {
  return <Action title="Search" onPress={onPress} />;
}

export default function Users() {
  const { volunteer, role } = useLocalSearchParams<{ volunteer?: string; role?: string }>();
  return <UsersView key={(volunteer ?? '') + ':' + (role ?? '')} volunteer={volunteer} initialRole={role} />;
}
function UsersView({ volunteer, initialRole }: { volunteer?: string; initialRole?: string }) {
  const volunteers = volunteer === 'true';
  const { request, user } = useAuth();
  const [draft, setDraft] = useState(''); const [search, setSearch] = useState('');
  const [role, setRole] = useState(() => ['DONOR','ORPHANAGE','VOLUNTEER','ADMIN'].includes(initialRole ?? '') ? initialRole! : ''); const [approval, setApproval] = useState(''); const [sort, setSort] = useState('newest');
  const [cursors, setCursors] = useState<string[]>([]); const cursor = cursors.at(-1);
  const [chosen, setChosen] = useState<Account | null>(null); const [reason, setReason] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const [openActions, setOpenActions] = useState<string | null>(null);
  const query = new URLSearchParams({ limit: '25', sort, includeStats: 'false' });
  if (volunteers || role) query.set('role', volunteers ? 'VOLUNTEER' : role); if (approval) query.set('approval', approval); if (search) query.set('search', search); if (cursor) query.set('cursor', cursor);
  const path = '/v1/admin/users?' + query.toString();
  const rows = useResource(useCallback(() => request<List>(path), [request, path]));
  const userIds = volunteers ? '' : (rows.value?.data.map(item => item.id).join(',') ?? '');
  const logins = useResource(useCallback(() => userIds ? request<{ data: { userId: string; lastLogin: string | null }[] }>('/v1/admin/users/last-logins?ids=' + encodeURIComponent(userIds)) : Promise.resolve({ data: [] }), [request, userIds]));
  const summary = useResource(useCallback(() => volunteers ? Promise.resolve(undefined) : request<{ data: Summary }>('/v1/admin/users/summary'), [request, volunteers]));
  const change = async () => {
    if (!chosen || !reason.trim() || busy) return;
    setBusy(true); setError('');
    try { await request('/v1/admin/users/' + encodeURIComponent(chosen.id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approval: chosen.approval === 'SUSPENDED' ? 'APPROVED' : 'SUSPENDED', reason: reason.trim() }) }); setChosen(null); setReason(''); setNotice('Account updated.'); rows.retry(); summary.retry(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to update account.'); }
    finally { setBusy(false); }
  };
  return <PageBody><View style={{gap:8}}><Text style={[s.kicker,{fontSize:10,color:'#087142'}]}>ADMINISTRATOR WORKSPACE</Text><Text style={{fontFamily:'Inter-Regular',fontSize:14,lineHeight:21,color:'#5f7066'}}>Find accounts, inspect activity, and manage access.</Text></View>
    {!volunteers && (summary.value ? <View style={s.row}>{([['Total Users', summary.value.data.total], ['Active Accounts', summary.value.data.active], ['Suspended Accounts', summary.value.data.suspended], ['New Users This Week', summary.value.data.newThisWeek]] as const).map(([name, value]) => <View key={name} style={{width:'48%',minHeight:90,backgroundColor:'#fff',borderWidth:1,borderColor:'#dce6dc',borderRadius:12,padding:14,justifyContent:'space-between'}}><Text style={{fontFamily:'Inter-Regular',fontSize:12,color:'#5f7066'}}>{name}</Text><Text style={{fontFamily:'Jakarta-Bold',fontSize:22,color:'#172b20'}}>{value}</Text></View>)}</View> : <Pending {...summary} />)}
    {!!notice && <Text style={s.copy}>{notice}</Text>}<Panel compact><Text style={[s.copy,{fontFamily:'Inter-SemiBold',color:'#172b20'}]}>Search</Text><TextInput value={draft} onChangeText={setDraft} placeholder="Email or name" maxLength={160} style={[s.input,{backgroundColor:'#f4f6f4'}]} />{!volunteers && <AdminSelect label="User type" value={role} options={[[ '', 'All users' ], ['DONOR','Donors'], ['ORPHANAGE','Orphanages'], ['VOLUNTEER','Volunteers'], ['ADMIN','Admins']]} onChange={v => { setCursors([]); setRole(v); }} />}<View style={[s.row,{flexWrap:'nowrap'}]}><AdminSelect label="Status" value={approval} options={[[ '', 'All statuses' ], ['APPROVED','Active'], ['PENDING','Pending'], ['SUSPENDED','Suspended']]} onChange={v => { setCursors([]); setApproval(v); }} /><AdminSelect label="Sort" value={sort} options={[[ 'newest', 'Newest first' ], ['oldest','Oldest first']]} onChange={v => { setCursors([]); setSort(v); }} /></View><AdminSearchButton onPress={() => { setCursors([]); setSearch(draft.trim()); }} /></Panel>
    {!rows.value ? <Pending {...rows} /> : <>{rows.value.data.length === 0 && <Panel compact title="No accounts found" />}{rows.value.data.map(item => <Panel key={item.id}><View style={{flexDirection:'row',alignItems:'center',gap:10,paddingBottom:12,borderBottomWidth:1,borderColor:'#dce6dc'}}><View style={{width:36,height:36,borderRadius:18,backgroundColor:'#eaf7d3',alignItems:'center',justifyContent:'center'}}><Text style={{fontFamily:'Inter-SemiBold',color:'#14532d'}}>{(item.displayName || item.email).charAt(0).toUpperCase()}</Text></View><View style={{flex:1}}><Text style={{fontFamily:'Inter-SemiBold',fontSize:15,color:'#172b20'}}>{item.displayName || item.email}</Text><Text style={{fontFamily:'Inter-Regular',fontSize:11,color:'#5f7066'}}>{item.email}</Text></View></View>{([['Role',human(item.role)],['Status',item.approval === 'APPROVED' ? 'Active' : human(item.approval)], volunteers ? ['Availability',item.available ? 'Available' : 'Unavailable'] : ['Registered On',new Date(item.createdAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})], ...(!volunteers ? [['Last Login',logins.error ? 'Unavailable' : !logins.value ? 'Loading...' : (logins.value.data.find(login => login.userId === item.id)?.lastLogin ? foodDate(logins.value.data.find(login => login.userId === item.id)!.lastLogin!) : 'Not recorded')]] : [])] as [string,string][]).map(([label,value])=><View key={label} style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10,paddingVertical:10,borderBottomWidth:1,borderColor:'#dce6dc'}}><Text style={{fontFamily:'Inter-SemiBold',fontSize:12,color:'#5f7066'}}>{label}</Text><Text style={{fontFamily:'Inter-Regular',fontSize:15,color:'#172b20',textAlign:'right',flexShrink:1}}>{value}</Text></View>)}<Pressable accessibilityRole="button" accessibilityLabel={'Actions for ' + (item.displayName || item.email)} accessibilityState={{expanded:openActions === item.id}} onPress={()=>setOpenActions(openActions === item.id ? null : item.id)} style={{alignSelf:'flex-end',padding:8}}><Feather name="more-horizontal" size={22} color="#aab8af" /></Pressable>{openActions === item.id && <><Action title="View Account" onPress={() => router.push({ pathname: '/admin/account', params: { id: item.id } })} />{item.id !== user?.id && <Action destructive={item.approval !== 'SUSPENDED'} title={item.approval === 'SUSPENDED' ? 'Reactivate account' : 'Suspend account'} onPress={() => { setError(''); setChosen(item); }} />}</>}</Panel>)}<View style={s.row}><Action title="Previous" disabled={!cursors.length} onPress={() => setCursors(v => v.slice(0, -1))} /><Action title="Next" disabled={!rows.value?.nextCursor} onPress={() => { if (rows.value?.nextCursor) setCursors(v => [...v, rows.value!.nextCursor!]); }} /></View></>}
    <Modal visible={!!chosen} transparent animationType="fade" onRequestClose={() => { if (!busy) setChosen(null); }}><View style={{ flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.65)', justifyContent: 'center', padding: 20 }}><Panel modal title={chosen?.approval === 'SUSPENDED' ? 'Reactivate account' : 'Suspend account'}><Text style={s.copy}>{chosen?.email}</Text><Text style={s.copy}>Reason</Text><TextInput style={s.input} value={reason} onChangeText={setReason} maxLength={500} multiline accessibilityLabel="Reason" />{!!error && <Text style={s.error}>{error}</Text>}<Action title={busy ? 'Saving…' : 'Confirm'} disabled={busy || !reason.trim()} onPress={() => void change()} /><Action title="Cancel" disabled={busy} onPress={() => { setChosen(null); setReason(''); }} /></Panel></View></Modal>
  </PageBody>;
}
