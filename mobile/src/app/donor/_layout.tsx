import { ActivityIndicator } from '@/components/foodguard/ThemedNative';
import { Redirect, Slot } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { canEnterRoleWorkspace } from '@/lib/launch-state';
import { WorkspaceShell } from '@/components/foodguard/WorkspaceShell';
export default function DonorLayout() {
  const { user, busy } = useAuth();
  if (!user && busy) return <ActivityIndicator />;
  if (user?.role !== 'DONOR') return <Redirect href="/" />;
  if (!canEnterRoleWorkspace(user)) return <Redirect href="/workspace" />;
  return <WorkspaceShell role="DONOR"><Slot /></WorkspaceShell>;
}
