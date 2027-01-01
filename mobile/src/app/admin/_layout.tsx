import { ActivityIndicator } from '@/components/foodguard/ThemedNative';
import { Redirect, Slot } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { WorkspaceShell } from '@/components/foodguard/WorkspaceShell';
export default function AdminLayout() {
  const { user, busy } = useAuth();
  if (!user && busy) return <ActivityIndicator />;
  if (user?.role !== 'ADMIN') return <Redirect href="/" />;
  if (!user.verified || user.approval !== 'APPROVED' || user.operational === false) return <Redirect href="/workspace" />;
  return <WorkspaceShell role="ADMIN"><Slot /></WorkspaceShell>;
}
