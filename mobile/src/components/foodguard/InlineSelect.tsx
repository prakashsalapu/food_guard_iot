import { Pressable, ScrollView, Text, View } from '@/components/foodguard/ThemedNative';
import { useState } from 'react';
import { Modal } from 'react-native';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useFoodguardAppearance } from '@/lib/appearance';
import { Action, s } from './DonorUI';
export function InlineSelect({ label, value, options, onChange, emphasized = false }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void; emphasized?: boolean }) {
  const { dark } = useFoodguardAppearance();
  const [open, setOpen] = useState(false);
  return <View style={{ gap: 5 }}><Text style={[s.copy, emphasized && { color: '#172b20', fontFamily: 'Inter-SemiBold' }]}>{label}</Text><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={() => setOpen(true)} style={[s.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}><Text style={[s.copy, emphasized && { color: '#172b20' }]}>{options.find(option => option.value === value)?.label ?? value}</Text><Feather name="chevron-down" size={16} color="#52665a" /></Pressable><Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}><View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0, 0, 0, 0.65)' }}><View style={{ backgroundColor: dark ? '#1C1C1E' : '#fff', borderRadius: 12, padding: 12, gap: 8 }}><Text style={s.heading}>{label}</Text><ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled>{options.map(option => <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: option.value === value }} onPress={() => { onChange(option.value); setOpen(false); }} style={{ minHeight: 44, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={s.copy}>{option.label}</Text>{option.value === value && <Feather name="check" size={16} color="#15803d" />}</Pressable>)}</ScrollView><Action title="Close" onPress={() => setOpen(false)} /></View></View></Modal></View>;
}
