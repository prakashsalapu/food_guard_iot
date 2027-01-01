import { useEffect, useState } from 'react';
import { Animated, Modal, Pressable, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, fonts, lightTheme } from '@/constants/native-theme';

export function SuccessDialog({ visible, title, description, onClose }: { visible: boolean; title: string; description: string; onClose: () => void }) {
  const { dark } = useFoodguardAppearance();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!visible) { progress.setValue(0); return; }
    const animation = Animated.timing(progress, { toValue: 1, duration: 180, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [visible, progress]);
  return <Modal visible={visible} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}><View style={{flex:1,alignItems:'center',justifyContent:'center'}}>
    <Animated.View pointerEvents="none" style={{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:'#000',opacity:progress.interpolate({inputRange:[0,1],outputRange:[0,0.65]})}} />
    <Animated.View accessibilityViewIsModal style={{width:'85%',maxWidth:360,borderRadius:24,overflow:'hidden',backgroundColor:dark?'#1C1C1E':lightTheme.card,opacity:progress,transform:[{scale:progress.interpolate({inputRange:[0,1],outputRange:[0.96,1]})}]}}>
      <View style={{alignItems:'center',paddingHorizontal:22,paddingTop:24,paddingBottom:22,gap:10}}><View style={{width:52,height:52,borderRadius:26,backgroundColor:dark?'#123B28':lightTheme.iconBackground,alignItems:'center',justifyContent:'center'}}><Feather name="check" size={27} color={dark?darkTheme.accent:lightTheme.primary}/></View><Text accessibilityRole="header" style={{fontFamily:fonts.bold,fontSize:18,textAlign:'center',color:dark?darkTheme.text:lightTheme.text}}>{title}</Text><Text style={{fontFamily:fonts.regular,fontSize:14,lineHeight:21,textAlign:'center',color:dark?darkTheme.secondary:'#606B63'}}>{description}</Text></View>
      <Pressable accessibilityRole="button" onPress={onClose} style={{minHeight:54,borderTopWidth:1,borderColor:dark?darkTheme.border:lightTheme.border,alignItems:'center',justifyContent:'center'}}><Text style={{fontFamily:fonts.semibold,fontSize:15,color:dark?'#F5F5F5':lightTheme.text}}>Done</Text></Pressable>
    </Animated.View>
  </View></Modal>;
}
