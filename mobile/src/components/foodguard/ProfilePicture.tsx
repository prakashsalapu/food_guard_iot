import { Text, View, Pressable as NativePressable, Text as NativeText, View as NativeView } from '@/components/foodguard/ThemedNative';
import { useCallback, useState } from 'react';
import { Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { photoPart } from '@/lib/photo-part';
import { useAuth } from '@/lib/auth';
import { useFoodguardAppearance } from '@/lib/appearance';
import { apiRoot } from '@/lib/api';
import { useWorkspaceUpdates } from '@/lib/workspace-updates';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { Action, Pending, s, useResource } from './DonorUI';

type UpdatedProfile = { data: { imageUrl?: string | null; displayName: string; address: string; adultContact: string; servicePoint: { lat: number; lng: number }; available?: boolean } };
type Props = { name: string; hasImage: boolean; onChanged: (profile?: UpdatedProfile) => void; editable?: boolean; size?: number; webInitials?: boolean; donorStyle?: boolean };
export function ProfilePicture({ name, hasImage, onChanged, editable = true, size = 72, webInitials = false, donorStyle = false }: Props) {
  const { request, user } = useAuth();
  const { dark } = useFoodguardAppearance();
  const { refreshProfile, sharedAvatar, avatar, avatarError } = useWorkspaceUpdates();
  const blocked = user?.role === 'ADMIN' && /\.trycloudflare\.com$/i.test(new URL(apiRoot()).hostname);
  const photo = useResource(useCallback(() => hasImage && !blocked && !sharedAvatar ? request<string>('/v1/me/profile/image?width=256') : Promise.resolve(undefined), [hasImage, blocked, sharedAvatar, request]));
  const [selected, setSelected] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const pick = async () => {
    if (busy || blocked) return; setMessage('');
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Allow access to your photos to change your profile picture.');
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
      if (result.canceled) return;
      const image = result.assets[0];
      if (!image || (image.fileSize != null && image.fileSize > 5 * 1024 * 1024)) throw new Error('Choose an image up to 5 MiB.');
      if (image.mimeType && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(image.mimeType)) throw new Error('Choose a JPEG, PNG, GIF or WebP image.');
      setSelected(image);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Image could not be selected.'); }
  };
  const update = async (remove: boolean) => {
    if (busy || blocked || (!remove && !selected)) return;
    setBusy(true); setMessage('');
    try {
      let updated: UpdatedProfile | undefined;
      if (remove) updated = await request<UpdatedProfile>('/v1/me/profile/image', { method: 'DELETE' });
      else if (selected) {
        const form = new FormData();
        form.append('image', photoPart(selected.uri, selected.fileName || 'profile.jpg', selected.mimeType || 'image/jpeg', uri => new File(uri)));
        updated = await request<UpdatedProfile>('/v1/me/profile/image', { method: 'POST', body: form });
      }
      setSelected(null); setMessage('Profile picture updated.'); onChanged(updated); photo.retry(); refreshProfile(remove ? 'removed' : 'updated');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Unable to update profile picture.'); }
    finally { setBusy(false); }
  };
  const image = selected?.uri || (hasImage ? sharedAvatar ? avatar : photo.value : undefined);
  return <View style={{ gap: 10 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
    {image ? <Image source={{ uri: image }} accessibilityLabel="Profile photo" style={{ width: size, height: size, borderRadius: size / 2 }} /> : hasImage && !blocked && !(sharedAvatar ? avatarError : photo.error) ? <Pending {...photo} /> : webInitials ? <NativeView style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#e1f1d4', alignItems: 'center', justifyContent: 'center' }}><NativeText style={{ fontFamily: 'Inter-SemiBold', fontSize: 21, color: '#165b30' }}>{name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'U'}</NativeText></NativeView> : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#e8f5e9', alignItems: 'center', justifyContent: 'center' }}><Text style={s.heading}>{name.trim().charAt(0).toUpperCase()}</Text></View>}
    {editable && <View style={{ flex: 1, gap: 8 }}>{donorStyle ? <NativePressable accessibilityRole="button" disabled={busy || blocked} onPress={() => void pick()} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 12, borderWidth: 1, borderColor: dark ? '#303630' : '#dce5de', borderRadius: 8, backgroundColor: dark ? '#252a25' : '#fff' }}><Feather name="upload" size={16} color={dark ? '#a0e5b7' : '#276143'} /><NativeText style={{ color: dark ? '#f0f4f1' : '#276143', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>Change photo</NativeText></NativePressable> : <Action title="Change photo" disabled={busy || blocked} onPress={() => void pick()} />}{hasImage && !selected && <Action title="Remove" disabled={busy || blocked} onPress={() => void update(true)} />}{donorStyle && <Text style={{ ...s.copy, fontSize: 12 }}>JPEG, PNG, GIF or WebP {'\u00b7'} Max 5 MiB</Text>}</View>}</View>
    {editable && !donorStyle && <Text style={s.copy}>JPEG, PNG, GIF or WebP {'\u00b7'} Max 5 MiB</Text>}
    {selected && <View style={{ gap: 8 }}><Action title={busy ? 'Uploading…' : 'Upload picture'} disabled={busy} onPress={() => void update(false)} /><Action title="Cancel crop" disabled={busy} onPress={() => setSelected(null)} /></View>}
    {!!message && <Text accessibilityRole="alert" style={s.copy}>{message}</Text>}{blocked && editable && <Text style={s.copy}>Administrator photo management requires a trusted local HTTPS connection.</Text>}
  </View>;
}
