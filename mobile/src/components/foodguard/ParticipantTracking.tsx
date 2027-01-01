import { useCallback, useState, type PropsWithChildren } from 'react';
import { Pressable, ScrollView, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { s } from './DonorUI';
import { DeliveryMap, type DeliveryMapStatus } from './DeliveryMap';
import { ContactActions } from './ContactActions';
import { trackingSteps } from '@/lib/delivery-presentation';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { useFoodguardAppearance } from '@/lib/appearance';

type Delivery = { id:string; status:string; progressStatus?:string; description?:string; quantity:string; unit:string; pickupLat?:number; pickupLng?:number; dropoffLat?:number; dropoffLng?:number; volunteer?:{displayName?:string|null}|null; volunteerContact?:string|null; progress?:{phase?:string;label:string;steps:{id:string;label:string;state:string;timestamp:string|null}[]} };
export function ParticipantTracking({ delivery, path, children }: PropsWithChildren<{delivery:Delivery;path:string}>) {
  const {dark}=useFoodguardAppearance();
  const [map,setMap]=useState<DeliveryMapStatus>({live:false,denied:false,route:null,arrival:null});
  const onStatus=useCallback((status:DeliveryMapStatus)=>setMap(status),[]);
  const accent=dark?darkTheme.accent:lightTheme.primary, text=dark?darkTheme.text:lightTheme.text, muted=dark?darkTheme.secondary:lightTheme.secondary, card=dark?darkTheme.card:lightTheme.card;
  const status=delivery.progress?.label ?? delivery.status.replaceAll('_',' ');
  const steps = trackingSteps(delivery.status, delivery.progress?.steps ?? []);
  return <ScrollView screenBackground keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page,{paddingTop:0}]}>
    <DeliveryMap key={delivery.id} path={path} delivery={delivery} compact onStatus={onStatus}/>
    <Text style={{fontFamily:fonts.semibold,fontSize:14,color:text}}>{status}</Text>
    <View style={{flexDirection:'row',gap:12}}>{[{label:'Estimated arrival', value:map.live && map.arrival ? new Date(map.arrival).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : 'Unavailable'}, {label:'Remaining distance', value:map.live && map.arrival && map.route ? `${((map.remainingM ?? map.route.distanceM)/1000).toFixed(1)} km` : 'Unavailable'}].map(item=><View key={item.label} style={{flex:1,minWidth:0,padding:12,borderRadius:10,backgroundColor:dark?'#202124':'#fff'}}><Text numberOfLines={1} adjustsFontSizeToFit style={{fontFamily:fonts.bold,fontSize:18,color:text}}>{item.value}</Text><Text style={{fontFamily:fonts.regular,fontSize:11,color:muted}}>{item.label}</Text></View>)}</View>
    <View accessibilityLabel="Delivery progress" style={{flexDirection:'row',paddingVertical:4}}>{steps.map((step,index)=>{const completed=step.state==='completed', current=step.state==='active'||(step.state==='blocked'&&step.id===delivery.progress?.phase);return <View key={step.id} accessibilityLabel={`${step.label}, ${step.state}`} style={{flex:1,minWidth:0,alignItems:'center',gap:4}}>{index<steps.length-1&&<View style={{position:'absolute',height:1,top:12,left:'50%',right:'-50%',backgroundColor:dark?'#424448':'#d8deda'}}/>}<View style={{width:24,height:24,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:current?accent:dark?'#303236':'#edf0ed'}}><Feather name={completed?'check':current?'navigation':'circle'} size={13} color={current?card:completed?accent:muted}/></View><Text numberOfLines={2} style={{fontFamily:current?fonts.bold:fonts.regular,fontSize:10,textAlign:'center',color:current?accent:muted}}>{step.label}</Text></View>;})}</View>
    <View style={{gap:4}}><Text style={{fontFamily:fonts.regular,fontSize:11,color:muted}}>Volunteer</Text><Text style={{fontFamily:fonts.semibold,color:text}}>{delivery.volunteer?.displayName || 'Not assigned'}</Text><ContactActions compact name={delivery.volunteer?.displayName || 'volunteer'} phone={delivery.volunteerContact}/></View>
    {children}</ScrollView>;
}

export function TrackingSection({title,children}:PropsWithChildren<{title:string}>) {
  const [open,setOpen]=useState(false);
  const {dark}=useFoodguardAppearance();
  return <View style={{borderRadius:10,backgroundColor:dark?'#202124':'#fff',paddingHorizontal:12}}><Pressable accessibilityRole="button" accessibilityState={{expanded:open}} onPress={()=>setOpen(value=>!value)} style={{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}><Text style={{fontFamily:fonts.semibold,fontSize:14,color:dark?darkTheme.text:lightTheme.text,flex:1}}>{title}</Text><Feather name={open?'chevron-up':'chevron-down'} size={18} color={dark?darkTheme.secondary:lightTheme.secondary}/></Pressable>{open&&<View style={{gap:8,paddingBottom:12}}>{children}</View>}</View>;
}

export function TrackingLoading({error,retry}:{error:string;retry:()=>void}) {
  const {dark}=useFoodguardAppearance();
  if(error)return <View style={s.page}><Text accessibilityRole="alert" style={s.error}>{error}</Text><Pressable accessibilityRole="button" onPress={retry} style={{paddingVertical:12}}><Text style={s.heading}>Retry</Text></Pressable></View>;
  return <View accessibilityLabel="Loading delivery" style={s.page}>{[240,58,78].map(height=><View key={height} style={{height,borderRadius:12,backgroundColor:dark?'#202124':'#e8ece8'}}/>)}</View>;
}
