import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { router } from 'expo-router';
import { ScrollView, Text, View } from './ThemedNative';
import { Action, s } from './DonorUI';
import { foodAmount } from '@/lib/food-display';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
const AnimatedPath = Animated.createAnimatedComponent(Path);
export function DeliverySuccess({ delivery, animate = true }: { delivery: { description?:string; category?:string; quantity:string; unit:string; recipientName?:string|null }; animate?:boolean }) {
 const {dark}=useFoodguardAppearance();
 const [pop]=useState(()=>new Animated.Value(animate?0:1)), [check]=useState(()=>new Animated.Value(animate?0:1)), [ripple]=useState(()=>new Animated.Value(animate?0:1));
 useEffect(()=>{let live=true; let animation:Animated.CompositeAnimation|undefined;
 const show=()=>{pop.setValue(1);check.setValue(1);ripple.setValue(1);};
 void AccessibilityInfo.isReduceMotionEnabled().then(reduced=>{if(!live)return;if(reduced||!animate){show();return;}animation=Animated.parallel([Animated.timing(pop,{toValue:1,duration:600,useNativeDriver:false}),Animated.sequence([Animated.delay(300),Animated.timing(check,{toValue:1,duration:550,useNativeDriver:false})]),Animated.sequence([Animated.delay(150),Animated.timing(ripple,{toValue:1,duration:1200,useNativeDriver:false})])]);animation.start();}).catch(()=>{if(live)show();});
 const listener=AccessibilityInfo.addEventListener('reduceMotionChanged',reduced=>{if(reduced){animation?.stop();show();}});
 return()=>{live=false;animation?.stop();listener.remove();};},[animate,pop,check,ripple]);
 const accent=dark?darkTheme.button:lightTheme.primary;
 return <ScrollView screenBackground contentContainerStyle={{flexGrow:1,alignItems:'center',justifyContent:'center',padding:24,gap:16}}>
 <View accessibilityElementsHidden style={{width:112,height:112,marginBottom:8}}><Animated.View style={{position:'absolute',top:6,left:6,width:100,height:100,borderWidth:2,borderRadius:50,borderColor:accent,opacity:ripple.interpolate({inputRange:[0,1],outputRange:[0.25,0]}),transform:[{scale:ripple.interpolate({inputRange:[0,1],outputRange:[0.9,1.6]})}]}}/><Animated.View style={{opacity:pop,transform:[{scale:pop.interpolate({inputRange:[0,1],outputRange:[0.65,1]})}]}}><Svg width={112} height={112} viewBox="0 0 100 100"><Circle cx={50} cy={50} r={44} fill={accent}/><AnimatedPath d="M29 50 44 65 73 35" fill="none" stroke="#FFFFFF" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="65" strokeDashoffset={check.interpolate({inputRange:[0,1],outputRange:[65,0]})}/></Svg></Animated.View></View>
 <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={{fontFamily:fonts.bold,fontSize:26,textAlign:'center',color:dark?darkTheme.text:lightTheme.text}}>Delivery successful!</Text><Text style={[s.copy,{textAlign:'center',lineHeight:23}]}>{"You've delivered more than food.\nYou've delivered hope."}</Text>
 <View style={{width:'100%',maxWidth:360,padding:16,borderRadius:12,borderWidth:1,borderColor:dark?darkTheme.border:lightTheme.border,backgroundColor:dark?'#1C1C1E':lightTheme.card,gap:10}}><Text style={{fontFamily:fonts.semibold,color:dark?darkTheme.accent:lightTheme.primary,textAlign:'center'}}>Delivery completed</Text><Text style={[s.copy,{fontSize:12,textAlign:'center'}]}>Food received and OTP verified</Text><Text style={s.heading}>{delivery.description||delivery.category||'Food donation'}</Text><View style={{flexDirection:'row',justifyContent:'space-between',gap:16}}><Text style={s.copy}>Quantity delivered</Text><Text style={s.copy}>{foodAmount(delivery.quantity,delivery.unit)}</Text></View>{!!delivery.recipientName&&<View style={{flexDirection:'row',justifyContent:'space-between',gap:16}}><Text style={s.copy}>Delivered to</Text><Text style={[s.copy,{flexShrink:1,textAlign:'right'}]}>{delivery.recipientName}</Text></View>}</View><View style={{width:'100%',maxWidth:360}}><Action title="Back to Tasks" onPress={()=>router.replace('/volunteer/tasks')}/></View></ScrollView>;
}
