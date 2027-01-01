import { ImageBackground, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { darkTheme, fonts } from '@/constants/native-theme';
import { useFoodguardAppearance } from '@/lib/appearance';

const hero = require('../../../assets/foodguard/hero-volunteer.webp');
export const dashboardTokens = { radius: 16, gap: 10, horizontal: 14, green: '#46EAA0', amber: '#FFB52B', violet: '#BC75FF' } as const;

export function DashboardBanner({ onPress, active }: { onPress: () => void; active: boolean }) {
  return <ImageBackground source={hero} imageStyle={{ transform: [{ scaleX: -1 }] }} style={{ minHeight: 206, borderRadius: dashboardTokens.radius, overflow: 'hidden', borderWidth: 1, borderColor: darkTheme.border, justifyContent: 'center' }}>
    <LinearGradient colors={['#00120C', 'rgba(0,18,12,0.92)', 'rgba(0,18,12,0.12)']} locations={[0, 0.48, 1]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ ...absoluteFill }} />
    <View style={{ padding: 20, alignItems: 'flex-start', gap: 9 }}>
      <Text style={{ fontFamily: fonts.bold, color: dashboardTokens.green, fontSize: 10, letterSpacing: 2 }}>VOLUNTEER WORKSPACE</Text>
      <Text style={{ fontFamily: fonts.bold, color: '#F5F7F6', fontSize: 23, lineHeight: 26 }}>Deliver food,{ '\n' }spread <Text style={{ color: dashboardTokens.green, fontStyle: 'italic' }}>kindness.</Text></Text>
      <Text style={{ fontFamily: fonts.regular, color: '#D2D9D5', fontSize: 14, lineHeight: 19, maxWidth: 190 }}>Pick up, deliver, and help{ '\n' }reduce food waste.</Text>
      <Pressable accessibilityRole="button" onPress={onPress} style={{ marginTop: 6, minHeight: 40, borderRadius: 9, backgroundColor: '#0BAD59', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 12 }}><Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: '#FFFFFF' }}>{active ? 'Continue Delivery' : 'Find Delivery Tasks'}</Text><Feather name="arrow-right" size={19} color="#FFFFFF" /></Pressable>
    </View>
  </ImageBackground>;
}
const absoluteFill = { position: 'absolute' as const, top: 0, right: 0, bottom: 0, left: 0 };

export function PremiumMetric({ label, detail, value, icon, tone, onPress, compact = false }: { label: string; detail?: string; value: string | number; icon: 'package' | 'truck' | 'box' | 'radio' | 'clipboard' | 'clock' | 'check-circle'; tone: 'green' | 'amber' | 'violet'; onPress?: () => void; compact?: boolean }) {
  const { dark } = useFoodguardAppearance();
  if (compact) {
    const iconColor = tone === 'amber' ? (dark ? '#F5B85C' : '#945B0D') : tone === 'violet' ? (dark ? '#C69AFF' : '#6941A5') : (dark ? darkTheme.accent : '#28683A');
    const card = <><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}><View style={{width:34,height:34,borderRadius:10,backgroundColor:dark?darkTheme.elevated:'#E5F2E7',alignItems:'center',justifyContent:'center'}}><Feather name={icon} size={18} color={iconColor}/></View><Text numberOfLines={1} adjustsFontSizeToFit style={{fontFamily:fonts.bold,fontSize:24,color:dark?darkTheme.text:'#152019',flexShrink:1,marginLeft:8}}>{value}</Text></View><Text style={{fontFamily:fonts.semibold,fontSize:12,lineHeight:17,color:dark?darkTheme.secondary:'#606B63'}}>{label}</Text></>;
    const style = {width:'48%' as const,flexGrow:1,minHeight:104,borderRadius:18,borderWidth:1,borderColor:dark?darkTheme.border:'#DDE2DD',backgroundColor:dark?darkTheme.card:'#FFFFFF',padding:14,justifyContent:'space-between' as const,gap:8};
    return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={style}>{card}</Pressable> : <View style={style}>{card}</View>;
  }
  const color = tone === 'amber' ? dashboardTokens.amber : tone === 'violet' ? dashboardTokens.violet : dashboardTokens.green;
  const iconBg = tone === 'amber' ? '#302307' : tone === 'violet' ? '#211A38' : '#063D27';
  return <Pressable accessibilityRole="button" onPress={onPress} style={{ width: '48%', minHeight: 132, borderRadius: dashboardTokens.radius, backgroundColor: dark ? darkTheme.card : '#FFFFFF', borderWidth: 1, borderColor: dark ? darkTheme.border : '#DDE7DF', padding: 16, justifyContent: 'space-between', gap: 10 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><View style={{ width: 42, height: 42, borderRadius: 11, backgroundColor: dark ? iconBg : '#EAF5ED', alignItems: 'center', justifyContent: 'center' }}><Feather name={icon} size={23} color={dark ? color : '#15803D'} /></View><Text style={{ fontFamily: fonts.bold, fontSize: 26, color: dark ? darkTheme.text : '#172B20' }}>{value}</Text></View>
    <Text style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 19, color: dark ? darkTheme.text : '#172B20' }}>{label}</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}><Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 11, color: dark ? darkTheme.secondary : '#52665A' }}>{detail}</Text><View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: dark ? darkTheme.elevated : '#EAF5ED', alignItems: 'center', justifyContent: 'center' }}><Feather name="chevron-right" size={17} color={dark ? dashboardTokens.green : '#15803D'} /></View></View>
  </Pressable>;
}
