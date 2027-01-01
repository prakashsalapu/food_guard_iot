import { FoodDetailActionBar, FoodDetailSummary } from '@/components/foodguard/FoodDetailSummary';
import { foodAmount, foodDate } from '@/lib/food-display';
import { Pressable, ScrollView, Text, TextInput, View } from '@/components/foodguard/ThemedNative';
import { useCallback, useEffect, useState } from "react";

import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useAuth } from "@/lib/auth";
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { canWithdrawDonation } from '@/lib/donation-editor';
import { SuccessDialog } from '@/components/foodguard/SuccessDialog';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, fonts, lightTheme } from '@/constants/native-theme';
import { consumePublishedDonation } from '@/lib/donation-publication-notice';
import {
  Action,
  Panel,
  Pending,
  human,
  s,
  useResource,
  type Lot,
  type Page,
} from "@/components/foodguard/DonorUI";
export default function Detail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const [successOpen, setSuccessOpen] = useState(false);
  useFocusEffect(useCallback(() => { if (consumePublishedDonation(id)) setSuccessOpen(true); }, [id]));
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const path = "/v1/donations/" + encodeURIComponent(id);
  const detail = useResource(
    useCallback(() => request<{ data: Lot }>(path), [request, path]),
  );
  const history = useResource(
    useCallback(
      () =>
        request<
          Page<{
            id: string;
            toState: string;
            reason: string;
            occurredAt: string;
          }>
        >(path + "/history"),
      [request, path],
    ),
  );
  useWorkflowRefresh(() => { detail.retry(); history.retry(); });
  const lot = detail.value?.data;
  useEffect(() => { const deadline = lot && Date.parse(lot.useBy); if (!deadline || deadline <= now) return; const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(deadline - Date.now(), 2147483647))); return () => clearTimeout(timer); }, [lot, now]);
  const cancel = async () => {
    if (!lot || cancelling || !reason.trim() || !canWithdrawDonation(lot.status, lot.useBy, Date.now())) return;
    setCancelling(true); setError('');
    try { await request(path + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: reason.trim() }) }); setCancelOpen(false); detail.retry(); history.retry(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not cancel donation.'); detail.retry(); }
    finally { setCancelling(false); }
  };
  return (
    <View style={{ flex: 1 }}><ScrollView screenBackground contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, gap: 14 }}>
      <SuccessDialog visible={successOpen} title="Donation published!" description="Your food donation is now available to nearby recipients." onClose={() => setSuccessOpen(false)} />
      {lot ? (
        <>
          <FoodDetailSummary food={lot} showSafety />
          <Panel>
            {canWithdrawDonation(lot.status, lot.useBy, now) && (!cancelOpen ? <Pressable accessibilityRole="button" onPress={() => setCancelOpen(true)} style={{minHeight:44,alignItems:'center',justifyContent:'center'}}><Text style={{fontFamily:fonts.semibold,color:dark?darkTheme.error:'#B42318'}}>Cancel donation</Text></Pressable> : <><Text style={s.copy}>Withdraw {lot.description} ({foodAmount(lot.quantity, lot.unit)}) and release any reservation?</Text><TextInput style={s.input} accessibilityLabel="Reason" placeholder="Reason" maxLength={500} value={reason} onChangeText={setReason} /><Action title={cancelling ? 'Cancelling…' : 'Confirm cancellation'} disabled={cancelling || !reason.trim()} onPress={() => void cancel()} /><Action title="Keep donation" disabled={cancelling} onPress={() => setCancelOpen(false)} /></>)}
            {!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
          </Panel>

        </>
      ) : (
        <Pending {...detail} />
      )}
      <Panel title="Donation history">
        {history.value ? (
          history.value.data.map((event) => (
            <Text key={event.id} style={s.copy}>
              {human(event.toState)} ·{" "}
              {foodDate(event.occurredAt)} · {event.reason}
            </Text>
          ))
        ) : (
          <Pending {...history} />
        )}
      </Panel>
      <Action
        title="My donations"
        onPress={() => router.navigate({ pathname: "/donor/history", params: { view: "donations" } })}
      />
    </ScrollView>{lot && lot.status === 'AVAILABLE' && canWithdrawDonation(lot.status, lot.useBy, now) && <FoodDetailActionBar><Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/donor/create', params: { id: lot.id } })} style={{minHeight:44,borderWidth:1,borderColor:dark?darkTheme.border:lightTheme.border,borderRadius:12,alignItems:'center',justifyContent:'center'}}><Text style={{fontFamily:fonts.semibold,color:dark?darkTheme.accent:lightTheme.primary}}>Edit donation</Text></Pressable></FoodDetailActionBar>}</View>
  );
}
