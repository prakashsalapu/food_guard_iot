import { foodAmount } from '@/lib/food-display';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { PremiumMetric } from '@/components/foodguard/PremiumDashboard';
import { PageBody, Pending, human, useResource, type Page } from '@/components/foodguard/DonorUI';
import { Availability, type VolunteerJob } from '@/components/foodguard/VolunteerUI';
import { useCallback, useEffect, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { useWorkflowRefresh } from '@/lib/use-workflow-refresh';
import { matchingActiveDelivery } from '@/lib/volunteer-display';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { statusColors } from '@/lib/status-colors';

type Metrics = { completed: number };
export default function VolunteerDashboard() {
  const { request } = useAuth();
  const [now, setNow] = useState(() => Date.now());
  const { dark } = useFoodguardAppearance();
  const c = { card:dark?darkTheme.card:lightTheme.card, border:dark?darkTheme.border:lightTheme.border, text:dark?darkTheme.text:lightTheme.text, secondary:dark?darkTheme.secondary:'#606B63', accent:dark?darkTheme.accent:lightTheme.primary, icon:dark?darkTheme.elevated:lightTheme.iconBackground };
  const tasks = useResource(useCallback(() => request<Page<VolunteerJob>>('/v1/deliveries?view=nearby&limit=12'), [request]), true);
  const active = useResource(useCallback(() => request<Page<VolunteerJob>>('/v1/deliveries?view=active&limit=12'), [request]), true);
  useFocusEffect(useCallback(() => { setNow(Date.now()); }, []));
  useEffect(() => {
    const next = active.value?.data.reduce<number | undefined>((earliest, job) => {
      const expiry = Date.parse(job.useBy);
      return Number.isFinite(expiry) && expiry > now && (earliest === undefined || expiry < earliest) ? expiry : earliest;
    }, undefined);
    if (next === undefined) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - now + 1, 2147483647));
    return () => clearTimeout(timer);
  }, [active.value, now]);
  const activeId = active.value?.data[0]?.id;
  const delivery = useResource(useCallback(() => activeId ? request<{ data: { id: string; assignment?: { code?: string | null } | null } }>('/v1/deliveries/' + encodeURIComponent(activeId)) : Promise.resolve(undefined), [request, activeId]), true);
  const summary = useResource(useCallback(() => request<{ data: Metrics }>('/v1/deliveries/summary'), [request]), true);
  useWorkflowRefresh(() => { tasks.retry(); active.retry(); summary.retry(); if (activeId) delivery.retry(); });
  const activeDelivery = matchingActiveDelivery(activeId, delivery.value?.data);
  const current = active.value?.data.filter(job => ['ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'].includes(job.status) && Number.isFinite(Date.parse(job.useBy)) && Date.parse(job.useBy) > now) ?? [];
  const metrics = [
    {label:'Nearby tasks',value:tasks.value ? `${tasks.value.data.length}${tasks.value.nextCursor ? '+' : ''}` : '-',icon:'package',tone:'green',path:'/volunteer/tasks'},
    {label:'Active delivery',value:active.value ? `${current.length}${active.value.nextCursor ? '+' : ''}` : '-',icon:'truck',tone:'green',path:'/volunteer/delivery'},
    {label:'Completed deliveries',value:summary.value?.data.completed ?? '-',icon:'box',tone:'amber',path:'/volunteer/history'},
    {label:'Assigned device',value:activeId && current.some(job => job.id === activeId) ? (activeDelivery?.assignment?.code ?? '-') : '-',icon:'radio',tone:'violet',path:'/volunteer/monitoring'},
  ] as const;
  const card = (job:VolunteerJob, nearby:boolean) => <Pressable key={job.id} accessibilityRole="button" onPress={() => nearby ? router.push({pathname:'/volunteer/tasks',params:{taskId:job.id}}) : router.push({pathname:'/volunteer/delivery',params:{id:job.id}})} style={{backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:18,padding:14,flexDirection:'row',alignItems:'center',gap:12}}><View style={{width:40,height:40,borderRadius:11,backgroundColor:c.icon,alignItems:'center',justifyContent:'center'}}><Feather name={nearby?'package':'truck'} size={20} color={c.accent}/></View><View style={{flex:1,gap:4}}><Text numberOfLines={1} style={{fontFamily:fonts.semibold,fontSize:14,color:c.text}}>{job.description || human(job.category)}</Text><Text style={{fontFamily:fonts.regular,fontSize:12,color:c.secondary}}>{foodAmount(job.quantity, job.unit)}</Text></View>{nearby?<Feather name="chevron-right" size={20} color={c.accent}/>:<Text style={{...statusColors(job.status, dark),overflow:'hidden',fontFamily:fonts.semibold,fontSize:10,borderRadius:12,paddingHorizontal:8,paddingVertical:4}}>{human(job.status)}</Text>}</Pressable>;
  return <PageBody>
    <Availability dashboard />
    <Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:19,color:c.text}}>Delivery overview</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>{metrics.map(item => <PremiumMetric compact key={item.label} {...item} onPress={() => router.push(item.path)} />)}</View>
    {!!summary.error && <Pending {...summary}/>}
    {!!delivery.error && <Pending {...delivery}/>}
    <View style={{gap:10}}><Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:18,color:c.text}}>Current delivery</Text>{!active.value ? <Pending {...active}/> : current.length ? current.map(job => card(job,false)) : <Text style={{fontFamily:fonts.regular,fontSize:13,color:c.secondary}}>No current delivery.</Text>}</View>
    <View style={{gap:10}}><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:18,color:c.text}}>Nearby tasks</Text><Pressable accessibilityRole="button" accessibilityLabel="View all tasks" onPress={() => router.push('/volunteer/tasks')} style={{minHeight:44,justifyContent:'center'}}><Text style={{fontFamily:fonts.semibold,fontSize:12,color:c.accent}}>View all</Text></Pressable></View>{!tasks.value ? <Pending {...tasks}/> : tasks.value.data.length ? tasks.value.data.slice(0,4).map(job => card(job,true)) : <Text style={{fontFamily:fonts.regular,fontSize:13,color:c.secondary}}>No nearby tasks.</Text>}</View>
  </PageBody>;
}
