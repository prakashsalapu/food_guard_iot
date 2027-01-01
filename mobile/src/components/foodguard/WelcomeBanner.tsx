import { ImageBackground, Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useState } from 'react';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { workspaceGreeting, type WorkspaceRole } from '@/lib/workspace-navigation';
import { useFoodguardAppearance } from '@/lib/appearance';
import { buttonColors, darkTheme } from '@/constants/native-theme';

const images = {
  DONOR: require('../../../assets/foodguard/hero-donor.webp'),
  ORPHANAGE: require('../../../assets/foodguard/hero-orphanage.webp'),
  VOLUNTEER: require('../../../assets/foodguard/hero-volunteer.webp'),
  ADMIN: require('../../../assets/foodguard/hero-admin.webp'),
};
const copy: Record<WorkspaceRole, string> = {
  DONOR: 'Thank you for turning surplus food into meaningful community support.',
  ORPHANAGE: 'Your food donations, requests and incoming deliveries at a glance.',
  VOLUNTEER: 'Deliver food, spread kindness, and make a difference in your community.',
  ADMIN: 'Monitor platform operations and coordinate responsible food distribution.',
};
export function WelcomeBanner({ role, name, error, onRetry, action, title }: { title?: string; role: WorkspaceRole; name?: string; error?: string; onRetry: () => void; action?: { label: string; onPress: () => void } }) {
  const { dark } = useFoodguardAppearance();
  const [hour] = useState(() => new Date().getHours());
  const greeting = workspaceGreeting(role, hour);
  return <ImageBackground source={images[role]} imageStyle={{ opacity: dark ? 0.38 : 0.12, borderRadius: 16 }} style={{ minHeight: 180, borderWidth: 1, borderColor: '#dce9d9', borderRadius: 16, overflow: 'hidden', backgroundColor: dark ? '#0D1412' : '#f1f7ed', padding: 18, justifyContent: 'center' }}>
    {dark && <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0, 0, 0, 0.35)' }} />}
    <View style={{ gap: 8 }}><Text style={{ fontFamily: 'Inter-SemiBold', fontSize: 11, letterSpacing: 1.1, color: '#15803d' }}>{role === 'ADMIN' ? 'ADMINISTRATOR' : role} WORKSPACE</Text>
      <Text accessibilityRole="header" style={{ fontFamily: 'Jakarta-Bold', fontSize: 20, lineHeight: 25, letterSpacing: -0.7, color: '#18251b' }}>{title ?? (role === 'VOLUNTEER' ? 'Deliver food, spread kindness.' : <>{greeting}{name ? ', ' : ' '}<Text style={{ color: '#914800', fontStyle: role === 'ORPHANAGE' || role === 'ADMIN' ? 'normal' : 'italic' }}>{name ?? ''}!</Text></>)}</Text>
      <Text style={{ fontFamily: 'Inter-Regular', fontSize: 14, lineHeight: 21, color: dark ? '#E0E6E2' : '#4b5e4f' }}>{copy[role]}</Text>
      {!!error && <Pressable accessibilityRole="button" onPress={onRetry} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={{ color: '#9d2923', fontFamily: 'Inter-SemiBold', fontSize: 12 }}>{name ? 'Profile refresh failed.' : 'Profile name unavailable.'} Retry</Text></Pressable>}
      {role !== 'DONOR' && action && <Pressable accessibilityRole="button" onPress={action.onPress} style={{ alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 14, borderRadius: 9, backgroundColor: role === 'ADMIN' ? (dark ? buttonColors.dark.secondary : buttonColors.light.secondary) : dark ? darkTheme.button : '#15803d', flexDirection: 'row', alignItems: 'center', gap: 12 }}><Text style={{ color: role === 'ADMIN' ? (dark ? buttonColors.dark.text : buttonColors.light.text) : dark ? darkTheme.buttonText : '#fff', fontFamily: 'Inter-SemiBold', fontSize: 12 }}>{action.label}</Text><Feather name="arrow-right" size={16} color={dark ? darkTheme.buttonText : "#fff"} /></Pressable>}
    </View>
  </ImageBackground>;
}
