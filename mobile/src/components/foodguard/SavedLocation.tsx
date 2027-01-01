import { useCallback, useRef, useState } from 'react';
import { Text } from '@/components/foodguard/ThemedNative';
import { Action, Panel, Pending, s, useResource } from '@/components/foodguard/DonorUI';
import { LocationPicker, type ConfirmedLocation } from '@/components/foodguard/LocationPicker';
import { useAuth } from '@/lib/auth';
import { confirmedLocation } from '@/lib/registration-validation';
import { useWorkspaceUpdates } from '@/lib/workspace-updates';

type ProfileLocation = { address: string | null; servicePoint: { lat: number; lng: number } | null };

export function SavedLocation() {
  const { request } = useAuth();
  const profile = useResource(useCallback(() => request<{ data: ProfileLocation }>('/v1/me/profile'), [request]));
  if (!profile.value) return <Pending {...profile} />;
  const { address, servicePoint } = profile.value.data;
  return <LocationEditor initial={address && servicePoint ? { address, point: servicePoint } : null} />;
}

function LocationEditor({ initial }: { initial: ConfirmedLocation | null }) {
  const { request } = useAuth();
  const { refreshProfile } = useWorkspaceUpdates();
  const [location, setLocation] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const save = async () => {
    if (pending.current || !location || !confirmedLocation(location)) return;
    pending.current = true; setBusy(true); setMessage('');
    try {
      await request('/v1/me/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: location.address, servicePoint: location.point }) });
      refreshProfile(); setMessage('Location updated.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to update location.'); }
    finally { pending.current = false; setBusy(false); }
  };
  return <Panel title="Saved Location"><LocationPicker value={location} onChange={value => { setLocation(value); setMessage(''); }} label="Address & location" /><Action title={busy ? 'Saving…' : 'Save location'} disabled={busy || !confirmedLocation(location)} onPress={() => { void save(); }} />{!!message && <Text accessibilityRole="alert" style={s.copy}>{message}</Text>}</Panel>;
}
