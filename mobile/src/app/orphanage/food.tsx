import { Pressable, ScrollView, Text, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { NativeApiError, useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { foodAmount, foodDate } from '@/lib/food-display';
import { findReservation, withReservationDeadline, type ReservationResult } from '@/lib/reservation-flow';
import { SuccessDialog } from '@/components/foodguard/SuccessDialog';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { Pending, human, s, useResource } from '@/components/foodguard/DonorUI';
import { type NearbyLot } from '@/components/foodguard/OrphanageFood';
import { FoodDetailActionBar, FoodDetailSummary } from '@/components/foodguard/FoodDetailSummary';
import { canRequestFood } from '@/lib/orphanage-rules';

export default function FoodDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <FoodDetailContent key={id} id={id} />;
}
function FoodDetailContent({ id }: { id: string }) {
  const { request, user, getSessionGeneration, isCurrentSession } = useAuth();
  const { dark } = useFoodguardAppearance();
  const colors = dark ? { modal:'#1C1C1E', summary:'#0D1412', border:darkTheme.border, text:darkTheme.text, secondary:darkTheme.secondary, tag:'#123025', accent:darkTheme.accent, button:darkTheme.button, buttonText:darkTheme.buttonText } : { modal:lightTheme.card, summary:'#F4F8F4', border:lightTheme.border, text:lightTheme.text, secondary:'#606B63', tag:lightTheme.iconBackground, accent:lightTheme.primary, button:lightTheme.primary, buttonText:'#FFFFFF' };
  const [key] = useState(() => Crypto.randomUUID());
  const [busy, setBusy] = useState(false), [open, setOpen] = useState(false), [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false), [successId, setSuccessId] = useState('');
  const inFlight = useRef(false), ambiguous = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [now, setNow] = useState(() => Date.now());
  const resource = useResource(useCallback(() => request<{ data: NearbyLot }>('/v1/donations/' + encodeURIComponent(id)), [id, request]), true);
  const lot = resource.value?.data.id === id ? resource.value.data : undefined;
  useWorkflowRefresh(() => resource.retry());
  useEffect(() => { if (!lot?.useBy) return; const remaining = Date.parse(lot.useBy) - Date.now(); if (remaining <= 0) return; const timer = setTimeout(() => setNow(Date.now()), Math.min(remaining, 2147483647)); return () => clearTimeout(timer); }, [lot?.useBy, now]);
  const reserve = async () => {
    if (!lot || inFlight.current || (!ambiguous.current && !canRequestFood(lot, Date.now()))) { if (!inFlight.current) resource.retry(); return; }
    const owner = user?.id, generation = getSessionGeneration();
    if (!owner || !isCurrentSession(owner, generation)) return;
    inFlight.current = true; setBusy(true); setError('');
    const complete = (result: ReservationResult) => { if (!result.requestId || !result.deliveryId) throw new Error('Could not confirm reservation.'); if (mounted.current && isCurrentSession(owner, generation)) { ambiguous.current = false; setUncertain(false); setOpen(false); setSuccessId(result.requestId); resource.retry(); } };
    try {
      if (ambiguous.current) { const existing = await findReservation(request, lot.id); if (!mounted.current || !isCurrentSession(owner, generation)) return; if (existing) { complete(existing); return; } }
      const result = await withReservationDeadline(signal => request<{ data: ReservationResult }>('/v1/donations/' + encodeURIComponent(lot.id) + '/requests', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: '{}', signal }), 35000);
      complete(result.data);
    } catch (e) {
      if (!mounted.current || !isCurrentSession(owner, generation)) return;
      if (!(e instanceof NativeApiError) || e.status >= 500 || e.status === 408) {
        ambiguous.current = true; setUncertain(true);
        try { const existing = await findReservation(request, lot.id); if (existing) { complete(existing); return; } } catch { /* Retry will check again before using the same key. */ }
        if (mounted.current && isCurrentSession(owner, generation)) setError('Could not confirm the request. Retry to check its status safely.');
      } else { setError(e.message); resource.retry(); }
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  };
  return <View style={{ flex: 1 }}><ScrollView screenBackground contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, gap: 14 }}>
    {!lot ? <Pending {...resource} /> : <><FoodDetailSummary food={lot} showSafety pickupFallback="Pickup location is shared after reservation." />{!!resource.error && <Pending {...resource} />}
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => { if (!busy) setOpen(false); }}><View style={{ flex:1, justifyContent:'center', alignItems:'center', backgroundColor:'rgba(0, 0, 0, 0.65)', padding:20 }}><View style={{ width:'100%',maxWidth:360,backgroundColor:colors.modal,borderColor:colors.border,borderWidth:1,borderRadius:20,padding:20,gap:14 }}><View style={{ flexDirection:'row',alignItems:'center',gap:10 }}><Feather name="package" size={22} color={colors.accent}/><Text style={{fontFamily:fonts.bold,fontSize:18,color:colors.text}}>Request food</Text></View><View style={{padding:14,backgroundColor:colors.summary,borderColor:colors.border,borderWidth:1,borderRadius:12,gap:7}}><Text style={{fontFamily:fonts.semibold,fontSize:15,color:colors.text}}>{lot.description || human(lot.category)}</Text><Text style={{fontFamily:fonts.regular,fontSize:13,color:colors.secondary}}>{foodAmount(lot.quantity,lot.unit)}</Text>{!!lot.foodTags?.length && <View style={{flexDirection:'row',flexWrap:'wrap',gap:5}}>{lot.foodTags.map(tag => <Text key={tag} style={{backgroundColor:colors.tag,color:colors.accent,borderRadius:12,paddingHorizontal:8,paddingVertical:4,fontFamily:fonts.medium,fontSize:11}}>{tag}</Text>)}</View>}<Text style={{fontFamily:fonts.regular,fontSize:12,color:colors.secondary}}>Donor-declared use-by: {foodDate(lot.useBy)}</Text></View><Text style={{fontFamily:fonts.regular,fontSize:12,color:colors.secondary}}>Eligible requests are accepted immediately.</Text>{!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}<View style={{flexDirection:'row',gap:10}}><Pressable accessibilityRole="button" disabled={busy} onPress={() => setOpen(false)} style={{flex:1,minHeight:46,borderWidth:1,borderColor:colors.border,borderRadius:12,alignItems:'center',justifyContent:'center',opacity:busy?0.5:1}}><Text style={{fontFamily:fonts.semibold,color:dark ? darkTheme.error : '#B42318'}}>Cancel</Text></Pressable><Pressable accessibilityRole="button" disabled={busy || (!uncertain && !canRequestFood(lot, now))} onPress={() => void reserve()} style={{flex:1,minHeight:46,borderRadius:12,backgroundColor:colors.button,alignItems:'center',justifyContent:'center',opacity:busy?0.6:1}}><Text style={{fontFamily:fonts.semibold,color:colors.buttonText,fontSize:12}}>{busy?'Submitting…':'Confirm request'}</Text></Pressable></View></View></View></Modal></>}
    <SuccessDialog visible={!!successId} title="Food requested!" description="Your reservation has been confirmed." onClose={() => { const requestId = successId; setSuccessId(''); if (requestId) router.replace({pathname:'/orphanage/request',params:{id:requestId}}); }} />
  </ScrollView>{lot && (canRequestFood(lot, now) || uncertain) && <FoodDetailActionBar><Pressable accessibilityRole="button" disabled={busy} onPress={() => { setError(''); setOpen(true); }} style={{ minHeight: 48, borderRadius: 12, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}><Text style={{ fontFamily: fonts.semibold, color: colors.buttonText }}>{uncertain ? 'Check request' : 'Request food'}</Text></Pressable></FoodDetailActionBar>}</View>;
}
