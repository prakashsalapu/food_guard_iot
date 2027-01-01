import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useState } from 'react';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { fonts, notificationColors } from '@/constants/native-theme';
import { useFoodguardAppearance } from '@/lib/appearance';
import { notificationAge, notificationDay, notificationPresentation, type NotificationRecord } from '@/lib/notification-presentation';

const icons = { green:'check-circle', blue:'truck', orange:'alert-triangle', red:'x-circle', purple:'radio', teal:'map-pin', grey:'bell' } as const;

export function NotificationControls({ unread, disabled, onMarkAll, tab, onTab }: { unread: number; disabled: boolean; onMarkAll: () => void; tab?: 'all' | 'unread'; onTab?: (tab: 'all' | 'unread') => void }) {
  const { dark } = useFoodguardAppearance();
  const c = notificationColors[dark ? 'dark' : 'light'];
  return <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:8 }}>
    {onTab ? <View accessibilityRole="tablist" style={{ flexDirection:'row', gap:4, flexShrink:1 }}>{(['all','unread'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected:tab === value }} onPress={() => onTab(value)} style={{ minHeight:44, justifyContent:'center', paddingHorizontal:12, borderRadius:12, backgroundColor:tab === value ? c.selected : 'transparent' }}><Text style={{ fontFamily:fonts.semibold, fontSize:12, color:tab === value ? c.accent : c.secondary }}>{value === 'all' ? 'All' : `Unread${unread ? ` (${unread})` : ''}`}</Text></Pressable>)}</View> : <Text style={{ fontFamily:fonts.medium, fontSize:12, color:c.secondary }}>{unread} unread</Text>}
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onMarkAll} style={{ minHeight:44, justifyContent:'center', paddingHorizontal:4 }}><Text style={{ fontFamily:fonts.semibold, fontSize:12, color:disabled ? c.muted : c.accent }}>Mark all read</Text></Pressable>
  </View>;
}

export function NotificationGroups({ items, disabled, onOpen }: { items: NotificationRecord[]; disabled?: boolean; onOpen: (item: NotificationRecord) => void }) {
  const [now] = useState(() => Date.now());
  const { dark } = useFoodguardAppearance();
  const c = notificationColors[dark ? 'dark' : 'light'];
  return <>{(['Today','Yesterday','Earlier'] as const).map(day => {
    const rows = items.filter(item => notificationDay(item.createdAt, new Date(now)) === day);
    if (!rows.length) return null;
    return <View key={day} style={{ gap:7 }}><Text style={{ fontFamily:fonts.semibold, fontSize:11, letterSpacing:0.4, color:c.secondary, paddingTop:8, textTransform:'uppercase' }}>{day}</Text>{rows.map(item => {
      const display = notificationPresentation(item);
      const icon = icons[display.tone as keyof typeof icons] ?? icons.grey;
      return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${display.title}${item.readAt ? '' : ', unread'}`} disabled={disabled} onPress={() => onOpen(item)} style={{ flexDirection:'row', alignItems:'flex-start', gap:10, padding:10, borderRadius:12, borderWidth:1, borderColor:c.border, backgroundColor:item.readAt ? c.card : c.unread }}>
        <View style={{ width:34, height:34, borderRadius:10, alignItems:'center', justifyContent:'center', backgroundColor:c.icon }}><Feather name={icon} size={17} color={c.accent} /></View>
        <View style={{ flex:1, gap:3 }}><Text style={{ color:c.text, fontFamily:fonts.semibold, fontSize:13 }}>{display.title}</Text><Text style={{ color:c.secondary, fontFamily:fonts.regular, fontSize:12, lineHeight:17 }}>{display.description}</Text><Text style={{ color:c.accent, fontFamily:fonts.semibold, fontSize:12 }}>{display.action} →</Text><Text style={{ color:c.secondary, fontFamily:fonts.regular, fontSize:11 }}>{notificationAge(item.createdAt, now)}</Text></View>
        {!item.readAt && <View accessibilityLabel="Unread" style={{ width:6, height:6, borderRadius:3, backgroundColor:c.accent, marginTop:5 }} />}
      </Pressable>;
    })}</View>;
  })}</>;
}
