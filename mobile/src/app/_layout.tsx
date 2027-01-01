import { ThemedAlertProvider } from '@/components/foodguard/ThemedAlert';
import '@/lib/background-location';
import '@/lib/native-notifications';
import { NotificationLinks } from '@/lib/notification-links';
import { useFonts } from 'expo-font';
import { BrandedStartup } from '@/components/foodguard/Welcome';
import { AuthProvider } from '@/lib/auth';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { Action, Panel, s } from '@/components/foodguard/DonorUI';
import { Text, View } from '@/components/foodguard/ThemedNative';
import { theme } from '@/constants/foodguard';
import { RealtimeProvider } from '@/lib/realtime';
import { NotificationSoundProvider } from '@/lib/notification-sound';
import { AppearanceProvider, useFoodguardAppearance } from '@/lib/appearance';
import { StatusBar } from 'expo-status-bar';
import { NavigationBar } from 'expo-navigation-bar';
import { PushTokenSync } from '@/lib/push-sync';
import { lightTheme } from '@/constants/native-theme';
function RootStack() { const { dark } = useFoodguardAppearance(); return <Stack screenOptions={{ headerShown:false, headerStyle: { backgroundColor: dark ? '#0C0D0E' : lightTheme.background }, headerTintColor: theme.colors.primary, contentStyle: { backgroundColor: dark ? '#0C0D0E' : lightTheme.background } }}><Stack.Screen name="index" options={{ headerShown: false }} /><Stack.Screen name="login" options={{ title: 'Sign in' }} /><Stack.Screen name="register" options={{ title: 'Create account' }} /><Stack.Screen name="verify-email" options={{ title: 'Email verification' }} /><Stack.Screen name="forgot-password" options={{ title: 'Forgot password' }} /><Stack.Screen name="explore" options={{ title: 'About FoodGuard' }} /></Stack>; }
function SystemBars() { const { dark } = useFoodguardAppearance(); return <><StatusBar style={dark ? 'light' : 'dark'} /><NavigationBar style={dark ? 'light' : 'dark'} /></>; }
function Recovery({ retry }: Pick<ErrorBoundaryProps, 'retry'>) {
  const { dark } = useFoodguardAppearance();
  return <View style={{ flex: 1, backgroundColor: dark ? '#0C0D0E' : lightTheme.background, padding: 24, justifyContent: 'center' }}><Panel title="FoodGuard needs to reconnect"><Text accessibilityRole="alert" style={s.copy}>This screen could not be opened. Please try again.</Text><Action title="Try again" primary onPress={() => void retry()} /></Panel></View>;
}
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <AppearanceProvider><Recovery retry={retry} /></AppearanceProvider>;
}
export default function RootLayout() { const [loaded,error]=useFonts({'Inter-Regular':require('../../assets/foodguard/PlusJakartaSans-Regular.ttf'),'Inter-SemiBold':require('../../assets/foodguard/PlusJakartaSans-SemiBold.ttf'),'Jakarta-Bold':require('../../assets/foodguard/PlusJakartaSans-Bold.ttf'),'Jakarta-SemiBold':require('../../assets/foodguard/PlusJakartaSans-SemiBold.ttf'),'Jakarta-Regular':require('../../assets/foodguard/PlusJakartaSans-Regular.ttf'),'Jakarta-Medium':require('../../assets/foodguard/PlusJakartaSans-Medium.ttf')}); if(!loaded&&!error)return <BrandedStartup />; return <AppearanceProvider><ThemedAlertProvider><SystemBars/><AuthProvider><NotificationLinks/><PushTokenSync><RealtimeProvider><NotificationSoundProvider><RootStack /></NotificationSoundProvider></RealtimeProvider></PushTokenSync></AuthProvider></ThemedAlertProvider></AppearanceProvider>; }
