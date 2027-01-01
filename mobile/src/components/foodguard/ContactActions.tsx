import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useState } from 'react';
import { Linking } from 'react-native';
import { contactLinks } from '@/lib/contact-links';
import { FontAwesome } from '@expo/vector-icons';
import { s } from '@/components/foodguard/DonorUI';
export function ContactActions({ phone, name, compact = true }: { phone?: string | null; name: string; compact?: boolean }) {
  const [error, setError] = useState('');
  const links = contactLinks(phone);
  if (!links) return null;
  const open = async (url: string) => { setError(''); try { await Linking.openURL(url); } catch { setError('Unable to open this contact action.'); } };
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{!compact && <Text style={{ color: '#172b20', fontFamily: 'Inter-Regular', fontSize: 12 }}>{phone}</Text>}<Pressable accessibilityRole="link" accessibilityLabel={'Call ' + name} onPress={() => void open(links.call)} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#f4f6f4', alignItems: 'center', justifyContent: 'center' }}><Feather name="phone" size={18} color="#52665a" /></Pressable>{links.whatsapp && <Pressable accessibilityRole="link" accessibilityLabel={'Message ' + name + ' on WhatsApp'} onPress={() => void open(links.whatsapp!)} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#f4f6f4', alignItems: 'center', justifyContent: 'center' }}><FontAwesome name="whatsapp" size={21} color="#25D366" /></Pressable>}{!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}</View>;
}
