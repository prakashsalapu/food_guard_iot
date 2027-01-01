import { router } from 'expo-router';
import { Action, PageBody, Panel, s } from '@/components/foodguard/DonorUI';
import { Text } from '@/components/foodguard/ThemedNative';

export default function NotFound() {
  return <PageBody><Panel title="Page unavailable"><Text style={s.copy}>This FoodGuard link is unavailable. Return to your dashboard to continue.</Text><Action title="Return to FoodGuard" primary onPress={() => router.replace('/')} /></Panel></PageBody>;
}
