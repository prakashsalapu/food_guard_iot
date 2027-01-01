import { ActivityIndicator } from '@/components/foodguard/ThemedNative';
import { Redirect, Slot } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { canEnterRoleWorkspace } from '@/lib/launch-state';
import { VolunteerGPSProvider } from '@/lib/volunteer-gps';
import { WorkspaceShell } from '@/components/foodguard/WorkspaceShell';
export default function VolunteerLayout() {
  const { user, busy } = useAuth();
  if (!user && busy) return <ActivityIndicator />;
  if (user?.role !== 'VOLUNTEER') return <Redirect href="/" />;
  if (!canEnterRoleWorkspace(user)) return <Redirect href="/workspace" />;
  return <VolunteerGPSProvider><WorkspaceShell role="VOLUNTEER"><Slot /></WorkspaceShell></VolunteerGPSProvider>;
}
