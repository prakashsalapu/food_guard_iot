import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { NavigationBar } from 'expo-navigation-bar';
import { ActivityIndicator, StyleSheet, Text as StartupText, View as StartupView, useColorScheme } from 'react-native';
import { Pressable, ScrollView, Text, View, SafeAreaView } from './ThemedNative';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { WebIcon } from './AuthAppearance';
import { useFoodguardAppearance, useOptionalFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme } from '@/constants/native-theme';

const roles = [
  { role: 'DONOR', title: 'Donate food', subtitle: 'Share a little, change a lot', icon: 'heart-handshake' },
  { role: 'ORPHANAGE', title: 'Receive food', subtitle: 'Find food for your community', icon: 'building-2' },
  { role: 'VOLUNTEER', title: 'Become a volunteer', subtitle: 'Help good food travel further', icon: 'bike' },
] as const;

export function BrandedStartup() {
  const appearance = useOptionalFoodguardAppearance();
  const scheme = useColorScheme();
  const dark = appearance?.dark ?? scheme === 'dark';
  return <StartupView style={[s.startup, dark && { backgroundColor: darkTheme.background }]}><StatusBar style="light"/><WebIcon name="heart-handshake" size={42} color={dark ? darkTheme.accent : '#d8f8a1'}/><StartupText style={[s.startupText, dark && { color: darkTheme.text }]}>FoodGuard</StartupText><ActivityIndicator color={dark ? darkTheme.accent : '#d8f8a1'} style={{ marginTop: 22 }}/></StartupView>;
}

function Illustration() {
  return <Svg width="100%" height="160" viewBox="0 0 320 160" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Ellipse cx="160" cy="140" rx="126" ry="13" fill="#d8e9c8"/><Circle cx="160" cy="75" r="69" fill="#e7f2da"/>
    <Path d="M54 102 Q72 83 104 97 L127 110 L111 130 L72 124 Z" fill="#e1a773"/><Path d="M266 102 Q248 83 216 97 L193 110 L209 130 L248 124 Z" fill="#bf8059"/>
    <Path d="M89 80 Q160 65 231 80 L218 126 Q160 143 102 126 Z" fill="#f5b55c"/><Path d="M89 80 Q160 96 231 80" fill="none" stroke="#b77233" strokeWidth="3"/>
    <Rect x="117" y="56" width="87" height="40" rx="8" fill="#fff9e9"/><Path d="M128 57 Q130 36 146 44 Q155 25 169 43 Q184 30 192 57" fill="#6da95e"/>
    <Circle cx="141" cy="62" r="8" fill="#ee7853"/><Circle cx="181" cy="62" r="8" fill="#edaa43"/><Path d="M151 70 Q160 58 169 70 Q169 77 160 83 Q151 77 151 70Z" fill="#23734e"/>
    <Circle cx="66" cy="51" r="5" fill="#eeb658"/><Circle cx="252" cy="54" r="7" fill="#94c78e"/><Path d="M229 25 L232 33 L240 36 L232 39 L229 47 L226 39 L218 36 L226 33Z" fill="#e8b856"/>
  </Svg>;
}

export function Welcome() {
  const { dark } = useFoodguardAppearance();
  const colors = dark ? { bg: darkTheme.background, surface: darkTheme.card, text: darkTheme.text, muted: darkTheme.secondary, border: darkTheme.border, icon: darkTheme.accent } : { bg: lightTheme.background, surface: lightTheme.card, text: lightTheme.text, muted: lightTheme.secondary, border: lightTheme.border, icon: lightTheme.primary };
  return <SafeAreaView edges={['top','bottom']} style={[s.safe, { backgroundColor: colors.bg }]}><StatusBar style={dark ? 'light' : 'dark'}/><NavigationBar style={dark ? 'dark' : 'light'}/><ScrollView screenBackground contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={s.hero}>
    <View style={s.brand}><View style={s.brandIcon}><WebIcon name="heart-handshake" color="#fff" size={20}/></View><Text style={[s.brandText, { color: colors.text }]}>FoodGuard</Text></View>
    <Illustration/>
    <Text accessibilityRole="header" style={[s.heading, { color: colors.text }]}>Good food. Greater good.</Text>
    <Text style={[s.intro, { color: colors.muted }]}>Together, we can make every meal matter.</Text>
    </View>
    <View style={[s.actions, { backgroundColor: colors.surface }]}>
    <View style={s.roles}>{roles.map(item => <Pressable key={item.role} accessibilityRole="button" accessibilityLabel={item.title} onPress={() => router.push({ pathname: '/register', params: { role: item.role } })} style={[s.card, { backgroundColor: dark ? darkTheme.elevated : lightTheme.card, borderColor: colors.border }]}><View style={[s.icon, { backgroundColor: dark ? darkTheme.card : lightTheme.iconBackground }]}><WebIcon name={item.icon} color={colors.icon} size={22}/></View><View style={s.copy}><Text style={[s.roleTitle, { color: colors.text }]}>{item.title}</Text><Text style={[s.roleSubtitle, { color: colors.muted }]}>{item.subtitle}</Text></View><WebIcon name="arrow-right" color={colors.icon} size={18}/></Pressable>)}</View>
    <Pressable accessibilityRole="button" onPress={() => router.push('/login')} style={[s.signIn, {backgroundColor: dark ? darkTheme.button : lightTheme.primary}]}><Text style={[s.signInText, dark && { color: darkTheme.buttonText }]}>Sign in</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/register')} style={s.create}><Text style={[s.createText, { color: colors.text }]}>New here? <Text style={{ color: dark ? darkTheme.accent : lightTheme.primary }}>Create account</Text></Text></Pressable>
    </View>
  </ScrollView></SafeAreaView>;
}

const s = StyleSheet.create({
  startup: { flex: 1, backgroundColor: '#065f46', justifyContent: 'center', alignItems: 'center' }, startupText: { color: '#fff', fontSize: 25, fontWeight: '700', marginTop: 10 },
  safe: { flex: 1 }, content: { flexGrow: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 12, paddingBottom: 10 },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 12 }, actions: { borderRadius: 30, padding: 14 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, brandIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#126b48', alignItems: 'center', justifyContent: 'center' }, brandText: { fontFamily: 'Jakarta-Bold', fontSize: 18 },
  heading: { fontFamily: 'Jakarta-Bold', fontSize: 24, lineHeight: 31, textAlign: 'center', letterSpacing: -0.6 }, intro: { fontFamily: 'Inter-Regular', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 5 },
  roles: { gap: 9 }, card: { minHeight: 66, borderRadius: 16, borderWidth: 1, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 12 }, icon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, copy: { flex: 1 }, roleTitle: { fontFamily: 'Inter-SemiBold', fontSize: 14 }, roleSubtitle: { fontFamily: 'Inter-Regular', fontSize: 11, marginTop: 4 },
  signIn: { height: 52, borderRadius: 16, marginTop: 20, backgroundColor: '#126b48', justifyContent: 'center', alignItems: 'center' }, signInText: { color: '#fff', fontFamily: 'Inter-SemiBold', fontSize: 15 }, create: { minHeight: 46, justifyContent: 'center', alignItems: 'center' }, createText: { fontFamily: 'Inter-SemiBold', fontSize: 13 },
});
