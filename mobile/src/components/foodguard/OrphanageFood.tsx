import { Pressable, Text, View } from '@/components/foodguard/ThemedNative';
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { SvgXml } from 'react-native-svg';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { expiryText } from '@/lib/expiry';
import { statusColors } from '@/lib/status-colors';
import { useFoodguardAppearance } from '@/lib/appearance';
import { darkTheme, lightTheme, fonts, foodCardColors } from '@/constants/native-theme';
import { foodAmount, foodDate, pickupLocality } from '@/lib/food-display';
import { Action, FoodPhoto, human, type Lot } from './DonorUI';

export type NearbyLot = Lot & { distanceM?: number | null; availability?: string | null };
type FoodDisplayData = { id: string; description?: string; category: string; quantity: string; unit: string; status: string; useBy: string; preparedAt?: string; pickupAddress?: string; pickupLocality?: string | null; foodTags?: string[]; photoId?: string | null; distanceM?: number | null; availability?: string | null };
const noPhoto = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 82"><ellipse cx="64" cy="45" rx="59" ry="36" fill="#e6ece1"/><g fill="none" stroke="#a3b29c" stroke-width="2.5" stroke-linecap="round"><path d="M30 57a34 34 0 0 1 68 0H30ZM64 23v-6m-5 0h10M24 63h80M35 68h58M49 10c-3-4-3-6 0-9M76 10c-3-4-3-6 0-9M12 25h8m-4-4v8m92-4h8m-4-4v8"/></g></svg>';
export function FoodImage({ id, donorDark = false, compact = false }: { id?: string | null; donorDark?: boolean; compact?: boolean }) {
  const { dark } = useFoodguardAppearance();
  const tinted = donorDark || (compact && dark);
  return <View style={{ width: '100%', ...(compact ? { height: 150 } : { aspectRatio: 16 / 9 }), backgroundColor: tinted ? darkTheme.elevated : '#f1f4ee', overflow: 'hidden', borderTopLeftRadius: 15, borderTopRightRadius: 15, alignItems: 'center', justifyContent: 'center' }}>{id ? <FoodPhoto id={id} style={{ height: '100%', borderRadius: 0 }} /> : <><SvgXml width={100} height={64} xml={tinted ? noPhoto.replace('#e6ece1', '#1B2A22') : noPhoto} /><Text style={{ fontFamily: 'Inter-SemiBold', fontSize: 12, color: tinted ? '#aab8af' : '#405849' }}>Food photo not provided</Text></>}</View>;
}
export function Expiry({ useBy, compact = true, color }: { useBy: string; compact?: boolean; color?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const remaining = Date.parse(useBy) - Date.now(); if (!Number.isFinite(remaining) || remaining <= 0) return; const delay = Math.min(remaining, 60000); const timer = setTimeout(() => setNow(Date.now()), delay); return () => clearTimeout(timer); }, [useBy, now]);
  return <Text style={{ fontFamily: 'Inter-SemiBold', fontSize: 12, color: color ?? (Date.parse(useBy) <= now ? '#9b4b09' : '#66736b') }}>{expiryText(useBy, now, compact)}</Text>;
}
export function FoodCard({ lot }: { lot: NearbyLot }) {
  return <FoodDisplayCard orphanage lot={lot} onPress={() => router.push({ pathname: '/orphanage/food', params: { id: lot.id } })} />;
}
export function RefreshResults({ onPress, disabled = false }: { onPress: () => void; disabled?: boolean }) {
  const { dark } = useFoodguardAppearance();
  const accent = dark ? darkTheme.accent : lightTheme.primary;
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={{ minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: dark ? darkTheme.border : lightTheme.border, backgroundColor: dark ? darkTheme.elevated : lightTheme.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: disabled ? 0.55 : 1 }}><Feather name="refresh-cw" size={16} color={accent} /><Text style={{ color: accent, fontFamily: fonts.semibold, fontSize: 13 }}>Refresh Results</Text></Pressable>;
}
function tagBackground(tag: string) {
  const normalized = tag.trim().toLowerCase();
  if (['jain food', 'halal', 'kosher', 'gluten-free', 'dairy-free', 'nut-free'].includes(normalized)) return foodCardColors.dark.tags.restrictions;
  if (['vegetarian', 'non-vegetarian', 'eggetarian', 'vegan'].includes(normalized)) return foodCardColors.dark.tags.dietary;
  return foodCardColors.dark.tags.preparation;
}
export function FoodDisplayCard({ lot, onPress, hidePickup = false, actionTitle = 'View details \u2192' }: { lot: FoodDisplayData; onPress?: () => void; donor?: boolean; admin?: boolean; orphanage?: boolean; hidePickup?: boolean; actionTitle?: string }) {
  const { dark } = useFoodguardAppearance();
  const text = dark ? foodCardColors.dark.value : lightTheme.text;
  const secondary = dark ? foodCardColors.dark.secondary : lightTheme.secondary;
  const accent = dark ? darkTheme.accent : lightTheme.primary;
  const border = dark ? darkTheme.border : lightTheme.border;
  const locality = lot.pickupLocality ?? (hidePickup ? undefined : pickupLocality(lot.pickupAddress));
  const colors = statusColors(lot.availability ?? lot.status, dark);
  return <View style={{ borderRadius: 14, borderWidth: 1, borderColor: border, backgroundColor: dark ? darkTheme.card : lightTheme.card, padding: 16, gap: 12 }}>
    <View style={{ borderRadius: 12, overflow: 'hidden' }}><FoodImage id={lot.photoId} compact /></View>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}><Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 18, color: text }}>{lot.description || 'Food donation'}</Text><Text style={{ ...colors, overflow: 'hidden', fontFamily: fonts.semibold, fontSize: 10, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 }}>{human(lot.availability ?? lot.status)}</Text></View>
    <Text style={{ color: dark ? text : accent, fontSize: 12, fontFamily: fonts.medium }}>{foodAmount(lot.quantity, lot.unit)}{lot.distanceM != null ? ` \u00b7 ${lot.distanceM >= 1000 ? `${(lot.distanceM / 1000).toFixed(1)} km` : `${Math.round(lot.distanceM)} m`} away` : ''}</Text>
    {!!lot.foodTags?.length && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{lot.foodTags.map(tag => <Text key={tag} style={{ color: dark ? text : accent, backgroundColor: dark ? tagBackground(tag) : lightTheme.iconBackground, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, fontSize: 10, fontFamily: fonts.medium }}>{tag}</Text>)}</View>}
    <View accessible accessibilityLabel={`Pickup locality: ${locality ?? 'unavailable'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><Feather name="map-pin" size={17} color={secondary} /><Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 13, color: text }} numberOfLines={1}>{locality ?? 'Locality unavailable'}</Text></View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><Feather name="calendar" size={17} color={secondary} /><View style={{ flex: 1, gap: 3 }}><Text style={{ fontFamily: fonts.regular, fontSize: 11, color: secondary }}>Donor-declared use-by</Text><Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: text }}>{foodDate(lot.useBy)}</Text></View></View>
    <View style={{ borderTopWidth: 1, borderColor: border, paddingTop: 12, gap: 10 }}><Expiry useBy={lot.useBy} color={dark ? darkTheme.warning : '#9A4A00'} />{onPress && <Action title={actionTitle} onPress={onPress} />}</View>
  </View>;
}
