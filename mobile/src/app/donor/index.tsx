import { foodAmount } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useCallback, useState } from "react";
import { Image } from 'react-native';
import { router } from "expo-router";
import { useAuth } from "@/lib/auth";
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { PremiumMetric } from '@/components/foodguard/PremiumDashboard';
import { statusColors } from '@/lib/status-colors';
import {
  human,
  PageBody,
  Panel,
  Pending,
  s,
  useResource,
  type Lot,
  type Page,
} from "@/components/foodguard/DonorUI";

type Total = { status: string; unit: string; lots: number; quantity: string };
export default function Dashboard() {
  const { request } = useAuth();
  const [now] = useState(() => Date.now());
  const { dark } = useFoodguardAppearance();
  const colors = { card: dark ? darkTheme.card : lightTheme.card, border: dark ? darkTheme.border : lightTheme.border, text: dark ? darkTheme.text : lightTheme.text, secondary: dark ? darkTheme.secondary : '#606B63', accent: dark ? darkTheme.accent : lightTheme.primary, icon: dark ? darkTheme.elevated : lightTheme.iconBackground };
  const summary = useResource(
    useCallback(
      () => request<{ data: Total[] }>("/v1/donations/summary"),
      [request],
    ), true, "/v1/donations/summary",
  );
  const recent = useResource(
    useCallback(() => request<Page<Lot>>("/v1/donations?limit=3"), [request]), true, "/v1/donations?limit=3",
  );
  const categories = useResource(
    useCallback(
      () =>
        request<{ data: { category: string; count: number }[] }>(
          "/v1/donations/summary?groupBy=category",
        ),
      [request],
    ), true, "/v1/donations/summary?groupBy=category",
  );
  const tracking = useResource(
    useCallback(
      () =>
        request<
          Page<{
            id: string;
            status: string;
            useBy: string;
            description: string;
          }>
        >("/v1/deliveries?view=tracking&limit=12"),
      [request],
    ), true, "/v1/deliveries?view=tracking&limit=12",
  );
  useWorkflowRefresh(() => { summary.retry(); recent.retry(); categories.retry(); tracking.retry(); });
  const jobs = tracking.value?.data.filter(
    (job) =>
      ["ASSIGNED", "PICKED_UP", "IN_TRANSIT", "HOLD"].includes(job.status) &&
      Date.parse(job.useBy) > now,
  );
  const totals = summary.value?.data;
  const count = (status?: string) =>
    totals?.reduce(
      (n, row) => n + (!status || row.status === status ? row.lots : 0),
      0,
    );
  return (
    <PageBody>
      <Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:19,color:colors.text}}>Donation overview</Text>
      {!totals ? <Pending {...summary} /> : <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>{([
        ['Donations posted', undefined, 'package'],
        ['Available donations', 'AVAILABLE', 'check-circle'],
        ['Reserved donations', 'RESERVED', 'clock'],
        ['Distributed donations', 'DISTRIBUTED', 'truck'],
      ] as const).map(([label,status,icon]) => <PremiumMetric compact key={label} label={label} value={count(status) ?? '-'} icon={icon} tone="green" />)}</View>}
      <View style={{gap:10}}><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10}}><Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:18,color:colors.text}}>Recent donations</Text><Pressable accessibilityRole="button" accessibilityLabel="View all donations" onPress={() => router.push({pathname:'/donor/history',params:{view:'donations'}})} style={{minHeight:44,justifyContent:'center'}}><Text style={{fontFamily:fonts.semibold,fontSize:12,color:colors.accent}}>View all</Text></Pressable></View>
      {!recent.value ? <Pending {...recent} /> : recent.value.data.length ? recent.value.data.map(lot => <Pressable accessibilityRole="button" key={lot.id} onPress={() => router.push({pathname:'/donor/detail',params:{id:lot.id}})} style={{backgroundColor:colors.card,borderColor:colors.border,borderWidth:1,borderRadius:18,padding:14,flexDirection:'row',alignItems:'center',gap:12}}><View style={{width:40,height:40,borderRadius:11,backgroundColor:colors.icon,alignItems:'center',justifyContent:'center'}}><Feather name="package" size={20} color={colors.accent}/></View><View style={{flex:1,gap:4}}><Text numberOfLines={1} style={{fontFamily:fonts.semibold,fontSize:14,color:colors.text}}>{lot.description || 'Food donation'}</Text><Text style={{fontFamily:fonts.regular,fontSize:12,color:colors.secondary}}>{foodAmount(lot.quantity, lot.unit)} {'\u00b7'} {human(lot.category)}</Text></View><Text style={{...statusColors(lot.status, dark),overflow:'hidden',fontFamily:fonts.semibold,fontSize:10,borderRadius:12,paddingHorizontal:8,paddingVertical:4}}>{human(lot.status)}</Text></Pressable>) : <Text style={{fontFamily:fonts.regular,fontSize:13,color:colors.secondary}}>No donations yet.</Text>}</View>
      <Panel title="Delivery tracking">
        {!jobs ? (
          <Pending {...tracking} />
        ) : jobs.length ? (
          jobs.map((job) => (
            <Text key={job.id}>
              {job.description} · {human(job.status)}
            </Text>
          ))
        ) : (
          <Text>No active deliveries</Text>
        )}
      </Panel>
      {totals && (
        <Panel title="Donation totals by status and unit">
          {totals.length ? (
            totals.map((row) => (
              <Text key={row.status + row.unit}>
                {human(row.status)} · {row.lots} donations · {foodAmount(row.quantity, row.unit)}
              </Text>
            ))
          ) : (
            <Text>No donations yet</Text>
          )}
        </Panel>
      )}
      {totals && (
        <>
          <Panel title="Donation overview">
            <Text style={s.copy}>Donations by current status</Text>
            {["AVAILABLE", "RESERVED", "IN_DELIVERY", "DISTRIBUTED"].map(
              (status) => (
                <View key={status}>
                  <Text>
                    {human(status)} · {count(status)}
                  </Text>
                  <View
                    style={{
                      height: 6,
                      marginVertical: 5,
                      backgroundColor: "#e4eadf",
                    }}
                  >
                    <View
                      style={{
                        height: 6,
                        width: `${(100 * (count(status) ?? 0)) / Math.max(count() ?? 0, 1)}%`,
                        backgroundColor: "#5c8d4b",
                      }}
                    />
                  </View>
                </View>
              ),
            )}
          </Panel>
          <Panel title="Your impact">
            <Text style={s.copy}>Confirming donation outcomes</Text>
            <View style={s.row}>
              <View style={[s.card, { flex: 1, minWidth: 130, backgroundColor: "#edf6e7" }]}>
                <Text style={s.title}>{count("DISTRIBUTED")}</Text>
                <Text style={s.copy}>Distributed donations</Text>
              </View>
              <View style={[s.card, { flex: 1, minWidth: 130, backgroundColor: "#fff2de" }]}>
                <Text style={s.title}>{count("RESERVED")}</Text>
                <Text style={s.copy}>Reserved donations</Text>
              </View>
            </View>
            <Image
              source={require("../../../assets/foodguard/impact-meal.webp")}
              style={s.photo}
            />
          </Panel>
        </>
      )}
      <Panel title="Food types donated">
        {!categories.value ? (
          <Pending {...categories} />
        ) : categories.value.data.length ? (
          categories.value.data.map((row) => (
            <Text key={row.category}>
              {human(row.category)} · {row.count}
            </Text>
          ))
        ) : (
          <Text>No donations yet</Text>
        )}
      </Panel>
    </PageBody>
  );
}
