import { useCallback, useState, type PropsWithChildren } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { s } from './DonorUI';
import { DeliveryMap, type DeliveryMapStatus } from './DeliveryMap';
import { ContactActions } from './ContactActions';
import { trackingSteps } from '@/lib/delivery-presentation';
import { foodDate } from '@/lib/food-display';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { useFoodguardAppearance } from '@/lib/appearance';

type Delivery = { id:string; status:string; progressStatus?:string; description?:string; quantity:string; unit:string; pickupLat?:number; pickupLng?:number; dropoffLat?:number; dropoffLng?:number; volunteer?:{displayName?:string|null}|null; volunteerContact?:string|null; progress?:{phase?:string;label:string;steps:{id:string;label:string;state:string;timestamp:string|null}[]} };
export function ParticipantTracking({ delivery, path, children }: PropsWithChildren<{delivery:Delivery;path:string}>) {
  const {dark}=useFoodguardAppearance();
  const [map,setMap]=useState<DeliveryMapStatus>({live:false,denied:false,route:null,arrival:null});
  const onStatus=useCallback((status:DeliveryMapStatus)=>setMap(status),[]);
  const accent=dark?darkTheme.accent:lightTheme.primary, text=dark?darkTheme.text:lightTheme.text, muted=dark?darkTheme.secondary:lightTheme.secondary, card=dark?darkTheme.card:lightTheme.card;
  const status=delivery.progress?.label ?? delivery.status.replaceAll('_',' ');
  return <ScrollView screenBackground keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page,{paddingTop:0}]}>
    <DeliveryMap key={delivery.id} path={path} delivery={delivery} compact onStatus={onStatus}/>
    <Pressable accessibilityLabel="Back" accessibilityRole="button" onPress={()=>router.back()} style={{minHeight:44,alignSelf:'flex-start',flexDirection:'row',gap:8,alignItems:'center'}}><Feather name="arrow-left" size={21} color={text}/><Text style={{fontFamily:fonts.semibold,fontSize:13,color:text}}>Back</Text></Pressable>
    <View style={{flexDirection:'row',justifyContent:'space-between',gap:12}}><View><Text style={{fontFamily:fonts.bold,fontSize:22,color:text}}>{map.live && map.arrival ? new Date(map.arrival).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : 'ETA unavailable'}</Text><Text style={{fontFamily:fonts.regular,fontSize:12,color:muted}}>{map.live && map.arrival ? 'Estimated arrival' : 'Waiting for live route'}</Text></View><View><Text style={{fontFamily:fonts.bold,fontSize:18,color:text}}>{map.live && map.arrival && map.route ? `${((map.remainingM ?? map.route.distanceM)/1000).toFixed(1)} km` : 'Unavailable'}</Text><Text style={{fontFamily:fonts.regular,fontSize:12,color:muted}}>Distance</Text></View></View><Text style={{fontFamily:fonts.semibold,color:accent}}>{status}</Text><View accessibilityLabel="Delivery progress">{trackingSteps(delivery.status, delivery.progress?.steps ?? []).map((step,index,steps)=>{const completed=step.state==='completed', current=step.state==='active'||(step.state==='blocked'&&step.id===delivery.progress?.phase);return <View key={step.id} accessibilityLabel={`${step.label}, ${step.state}`} style={{flexDirection:'row',gap:10,minHeight:48}}><View style={{width:26,alignItems:'center'}}>{index<steps.length-1&&<View style={{position:'absolute',width:1,top:26,bottom:0,backgroundColor:dark?darkTheme.border:lightTheme.border}}/>}<View style={{width:26,height:26,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:current?accent:dark?darkTheme.elevated:lightTheme.iconBackground}}><Feather name={completed?'check':current?'navigation':'circle'} size={14} color={current?card:completed?accent:muted}/></View></View><View style={{flex:1,gap:2,paddingBottom:10}}><Text style={{fontFamily:current?fonts.bold:fonts.semibold,fontSize:12,color:current?accent:completed?text:muted}}>{step.label}</Text><Text style={{fontFamily:fonts.regular,fontSize:10,color:muted}}>{step.timestamp?foodDate(step.timestamp):current?(step.state==='blocked'?'On hold':'In progress'):'Pending'}</Text></View></View>;})}</View><Text style={{fontFamily:fonts.semibold,color:text}}>{delivery.volunteer?.displayName || 'Volunteer unavailable'}</Text><ContactActions compact name={delivery.volunteer?.displayName || 'volunteer'} phone={delivery.volunteerContact}/>{children}</ScrollView>;
}
