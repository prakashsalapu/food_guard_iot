import { Text, View } from './ThemedNative';
import { Feather } from './ThemedFeather';
import { trackingSteps, type ProgressStep } from '@/lib/delivery-presentation';
import { foodDate } from '@/lib/food-display';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
export function DeliveryTimeline({delivery}:{delivery:{status:string;progress?:{phase?:string;steps:ProgressStep[]}}}) {
 const {dark}=useFoodguardAppearance();const accent=dark?'#82B394':lightTheme.primary,muted=dark?darkTheme.secondary:lightTheme.secondary;
 return <View accessibilityLabel="Delivery progress">{trackingSteps(delivery.status,delivery.progress?.steps??[]).map((step,index,steps)=>{const completed=step.state==='completed',current=step.state==='active'||(step.state==='blocked'&&step.id===delivery.progress?.phase);return <View key={step.id} style={{flexDirection:'row',gap:10,minHeight:44}}><View style={{width:24,alignItems:'center'}}>{index<steps.length-1&&<View style={{position:'absolute',width:1,top:24,bottom:0,backgroundColor:completed?accent:dark?darkTheme.border:lightTheme.border}}/>}<View style={{width:24,height:24,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:dark?'#252527':lightTheme.iconBackground}}><Feather name={completed?'check':current?'navigation':'circle'} size={14} color={completed||current?accent:muted}/></View></View><View style={{flex:1,gap:2,paddingBottom:10}}><Text style={{fontFamily:current?fonts.bold:fonts.semibold,fontSize:12,color:completed||current?accent:muted}}>{step.label}</Text><Text style={{fontFamily:fonts.regular,fontSize:10,color:muted}}>{step.timestamp?foodDate(step.timestamp):current?(step.state==='blocked'?'On hold':'In progress'):'Pending'}</Text></View></View>;})}</View>;
}
