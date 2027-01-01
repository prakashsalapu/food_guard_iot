import { Text, View } from '@/components/foodguard/ThemedNative';
import { Platform } from 'react-native';
import { Action, Panel, s } from '@/components/foodguard/DonorUI';
import { Redirect, router, type Href } from "expo-router";
import { useAuth } from "@/lib/auth";
import { canEnterRoleWorkspace, launchState, requiresEmailVerification } from "@/lib/launch-state";
import { orphanageHome, volunteerHome } from "@/lib/routes";
import { Welcome, BrandedStartup } from "@/components/foodguard/Welcome";

export default function Index() {
  const { user, error, busy, restore } = useAuth();
  const state = launchState(busy, error, !!user);
  if (state === "loading") return <BrandedStartup />;
  if (state === "retry")
    return (
      <View style={{ flex: 1, padding: 32, justifyContent: 'center' }}>
        <Panel title="Reconnect to FoodGuard"><Text style={s.copy} accessibilityRole="alert">{error}</Text>
        <Action title="Retry session" onPress={() => void restore()} primary />
        <Action title="Return to login" onPress={() => router.replace('/login')} /></Panel>
      </View>
    );
  if (!user) return Platform.OS === 'android' ? <Welcome /> : <Redirect href="/login" />;
  if (user.role !== 'ADMIN' && user.policyAccepted === false) return <Redirect href="/workspace" />;
  if (requiresEmailVerification(user)) return <Redirect href="/verify-email" />;
  if (canEnterRoleWorkspace(user)) {
    if (user.role === "DONOR") return <Redirect href="/donor" />;
    if (user.role === "ORPHANAGE") return <Redirect href={orphanageHome as Href} />;
    if (user.role === "VOLUNTEER") return <Redirect href={volunteerHome as Href} />;
    if (user.role === "ADMIN") return <Redirect href={'/admin' as Href} />;
  }
  return (
    <Redirect
      href={{
        pathname: "/workspace",
        params: { role: user.role.toLowerCase() },
      }}
    />
  );
}
