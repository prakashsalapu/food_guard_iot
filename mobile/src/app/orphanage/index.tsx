import { foodAmount, foodDate } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { PremiumMetric } from '@/components/foodguard/PremiumDashboard';
import { PageBody, Pending, human, useResource, type Page } from '@/components/foodguard/DonorUI';
import type { NearbyLot } from '@/components/foodguard/OrphanageFood';
import { useCallback } from 'react';
import { router } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { useFoodguardAppearance } from '@/lib/appearance';
import { orphanageRequestsPath } from '@/lib/orphanage-requirements';
import { statusColors } from '@/lib/status-colors';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';

type Metrics = { activeRequests: number; completed: number };
type Job = { id: string; status: string; category: string; quantity: string; unit: string; description?: string; useBy: string };
type RequestRow = { id: string; category?: string; status: string; quantity: string; unit: string; createdAt: string };
type RequestPage = Page<RequestRow> & { activeCount?: number };

export default function Dashboard() {
  const { request } = useAuth();
  const { dark } = useFoodguardAppearance();
  const c = { card: dark ? darkTheme.card : lightTheme.card, border: dark ? darkTheme.border : lightTheme.border, text: dark ? darkTheme.text : lightTheme.text, secondary: dark ? darkTheme.secondary : '#606B63', accent: dark ? darkTheme.accent : lightTheme.primary, icon: dark ? darkTheme.elevated : lightTheme.iconBackground };
  const requirementsEnabled = process.env.EXPO_PUBLIC_FOOD_REQUIREMENTS_ENABLED === 'true';
  const metrics = useResource(useCallback(() => request<{ data: Metrics }>('/v1/deliveries/summary'), [request]), true);
  const nearby = useResource(useCallback(() => request<Page<NearbyLot>>('/v1/donations'), [request]), true);
  const requirements = useResource(useCallback(() => requirementsEnabled ? request<RequestPage>(orphanageRequestsPath(true)) : Promise.resolve(undefined), [request, requirementsEnabled]), true);
  const reservations = useResource(useCallback(() => request<RequestPage>('/v1/requests'), [request]), true);
  const tracking = useResource(useCallback(() => request<Page<Job>>('/v1/deliveries?view=tracking&limit=12'), [request]), true);
  useWorkflowRefresh(() => { metrics.retry(); nearby.retry(); if (requirementsEnabled) requirements.retry(); reservations.retry(); tracking.retry(); });
  const count = (page?: Page<unknown>) => page ? `${page.data.length}${page.nextCursor ? '+' : ''}` : '-';
  const metricRows = [
    { label:'Nearby donations shown', value:count(nearby.value), icon:'package', path:'/orphanage/nearby' },
    { label:'Active requests', value:requirementsEnabled ? requirements.value?.activeCount : metrics.value?.data.activeRequests, icon:'clipboard', path:'/orphanage/requests' },
    { label:'Incoming deliveries', value:count(tracking.value), icon:'truck', path:'/orphanage/deliveries' },
    { label:'Received donations', value:metrics.value?.data.completed, icon:'box', path:'/orphanage/history' },
  ] as const;
  return <PageBody>
    <Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:19,color:c.text}}>Food overview</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>{metricRows.map(item => <PremiumMetric compact key={item.label} label={item.label} value={item.value ?? '-'} icon={item.icon} tone="green" onPress={() => router.push(item.path)} />)}</View>
    {!!metrics.error && <Pending {...metrics}/>}
    {!!nearby.error && <Pending {...nearby}/>}
    {!!requirements.error && <Pending {...requirements}/>}
    <View style={{gap:10}}><Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:18,color:c.text}}>Incoming delivery</Text>
      {!tracking.value ? <Pending {...tracking}/> : tracking.value.data.length ? tracking.value.data.map(row => <Pressable key={row.id} accessibilityRole="button" onPress={() => router.push({pathname:'/orphanage/delivery',params:{id:row.id}})} style={{backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:18,padding:14,flexDirection:'row',alignItems:'center',gap:12}}><View style={{width:40,height:40,borderRadius:11,backgroundColor:c.icon,alignItems:'center',justifyContent:'center'}}><Feather name="truck" size={20} color={c.accent}/></View><View style={{flex:1,gap:4}}><Text style={{fontFamily:fonts.semibold,fontSize:14,color:c.text}}>{row.description || 'Food donation'}</Text><Text style={{fontFamily:fonts.regular,fontSize:12,color:c.secondary}}>{foodAmount(row.quantity, row.unit)} {'\u00b7'} {human(row.status)}</Text></View><Feather name="chevron-right" size={20} color={c.accent}/></Pressable>) : <Text style={{fontFamily:fonts.regular,fontSize:13,color:c.secondary}}>No incoming deliveries.</Text>}
    </View>
    <View style={{gap:10}}><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:18,color:c.text}}>Recent requests</Text><Pressable accessibilityRole="button" accessibilityLabel="View all requests" onPress={() => router.push('/orphanage/requests')} style={{minHeight:44,justifyContent:'center'}}><Text style={{fontFamily:fonts.semibold,fontSize:12,color:c.accent}}>View all</Text></Pressable></View>
      {!reservations.value ? <Pending {...reservations}/> : reservations.value.data.length ? reservations.value.data.slice(0,5).map(row => <Pressable key={row.id} accessibilityRole="button" onPress={() => router.push({pathname:'/orphanage/request',params:{id:row.id}})} style={{backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:18,padding:14,flexDirection:'row',alignItems:'center',gap:12}}><View style={{width:40,height:40,borderRadius:11,backgroundColor:c.icon,alignItems:'center',justifyContent:'center'}}><Feather name="clipboard" size={20} color={c.accent}/></View><View style={{flex:1,gap:4}}><Text style={{fontFamily:fonts.semibold,fontSize:14,color:c.text}}>{row.category ? human(row.category) : 'Food request'} {'\u00b7'} {foodAmount(row.quantity, row.unit)}</Text><Text style={{fontFamily:fonts.regular,fontSize:12,color:c.secondary}}>{foodDate(row.createdAt)}</Text></View><Text style={{...statusColors(row.status, dark),overflow:'hidden',fontFamily:fonts.semibold,fontSize:10,borderRadius:12,paddingHorizontal:8,paddingVertical:4}}>{human(row.status)}</Text></Pressable>) : <Text style={{fontFamily:fonts.regular,fontSize:13,color:c.secondary}}>No recent requests.</Text>}
    </View>
  </PageBody>;
}
