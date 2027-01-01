import { useState } from 'react';
import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useFoodguardAppearance, type AppearancePreference } from '@/lib/appearance';
import { s } from './DonorUI';
const options = [
  { value: 'system', label: 'System mode', detail: 'Follow your device appearance', icon: 'monitor' },
  { value: 'light', label: 'Light mode', detail: 'Always use the light appearance', icon: 'sun' },
  { value: 'dark', label: 'Dark mode', detail: 'Always use the dark appearance', icon: 'moon' },
] as const;
export function AppearanceSettings() {
  const { preference, setPreference, ready, dark } = useFoodguardAppearance();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const choose = async (value: AppearancePreference) => { if (busy) return; setBusy(true); setError(''); try { await setPreference(value); } catch { setError('Unable to save appearance. Please try again.'); } finally { setBusy(false); } };
  return <View style={[s.card,{backgroundColor:dark?'#121412':'#fff',borderColor:dark?'#303630':'#dfe7df'}]}><Text style={[s.heading,{color:dark?'#f0f4f1':'#172b20'}]}>Appearance</Text><Text style={[s.copy,{color:dark?'#a6b2aa':'#52665a'}]}>Choose how FoodGuard looks on this device.</Text>{options.map(option => <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{checked:preference===option.value,disabled:busy||!ready}} disabled={busy||!ready} onPress={()=>void choose(option.value)} style={{minHeight:64,flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderRadius:10,paddingHorizontal:14,paddingVertical:12,borderColor:preference===option.value?(dark?'#087044':'#15803d'):(dark?'#303630':'#e5e4d6')}}><Feather name={option.icon} size={21} color={dark?'#a6b2aa':'#52665a'}/><View style={{flex:1}}><Text style={{fontFamily:'Inter-SemiBold',color:dark?'#f0f4f1':'#172b20'}}>{option.label}</Text><Text style={[s.copy,{color:dark?'#a6b2aa':'#52665a'}]}>{option.detail}</Text></View><View style={{width:20,height:20,borderRadius:10,borderWidth:1,borderColor:preference===option.value?'#15803d':'#a6b2aa',alignItems:'center',justifyContent:'center'}}>{preference===option.value&&<View style={{width:10,height:10,borderRadius:5,backgroundColor:'#15803d'}}/>}</View></Pressable>)}{!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</View>;
}
