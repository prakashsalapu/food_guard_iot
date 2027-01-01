import { Text, View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { FoodPhoto, human } from '@/components/foodguard/DonorUI';
import { Expiry } from '@/components/foodguard/OrphanageFood';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
import { useFoodguardAppearance } from '@/lib/appearance';
import { foodAmount, foodDate, pickupLocality } from '@/lib/food-display';
import { statusColors } from '@/lib/status-colors';
import type { PropsWithChildren } from 'react';

type Food = { description?: string; quantity: string; unit: string; status: string; availability?: string | null; photoId?: string | null; foodTags?: string[]; preparedAt?: string; useBy: string; pickupAddress?: string | null };

export function FoodDetailActionBar({ children }: PropsWithChildren) {
  const { dark } = useFoodguardAppearance();
  return <View style={{ paddingHorizontal: 20, paddingVertical: 12, backgroundColor: dark ? darkTheme.card : lightTheme.card, borderTopWidth: 1, borderColor: dark ? darkTheme.border : lightTheme.border }}>{children}</View>;
}

export function FoodDetailSummary({ food, showSafety = false, pickupFallback }: { food: Food; showSafety?: boolean; pickupFallback?: string }) {
  const { dark } = useFoodguardAppearance();
  const text = dark ? darkTheme.text : lightTheme.text;
  const secondary = dark ? darkTheme.secondary : '#606B63';
  const surface = dark ? darkTheme.elevated : lightTheme.iconBackground;
  const accent = dark ? darkTheme.accent : lightTheme.primary;
  const border = dark ? darkTheme.border : lightTheme.border;
  const locality = pickupLocality(food.pickupAddress);
  const row = (icon: 'calendar' | 'map-pin', value: string) => <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Feather name={icon} size={17} color={secondary} /><Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: text }}>{value}</Text></View>;
  return <View style={{ backgroundColor: dark ? darkTheme.card : lightTheme.card, borderColor: border, borderWidth: 1, borderRadius: 20, padding: 16, gap: 14 }}>
    {food.photoId && <View style={{ height: 150, borderRadius: 14, overflow: 'hidden' }}><FoodPhoto id={food.photoId} style={{ width: '100%', height: '100%', borderRadius: 0 }} /></View>}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {!food.photoId && <View accessibilityLabel="Food photo not provided" style={{ width: 64, height: 64, borderRadius: 14, backgroundColor: surface, alignItems: 'center', justifyContent: 'center' }}><Feather name="image" size={25} color={secondary} /></View>}
      <View style={{ flex: 1, gap: 7 }}><Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 20, color: text }}>{food.description || 'Food donation'}</Text><View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}><Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: accent }}>{foodAmount(food.quantity, food.unit)}</Text><Text style={{ ...statusColors(food.availability ?? food.status, dark), overflow: 'hidden', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3, fontFamily: fonts.semibold, fontSize: 11 }}>{human(food.availability ?? food.status)}</Text></View></View>
    </View>
    {!!food.foodTags?.length && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{food.foodTags.map(tag => <Text key={tag} style={{ backgroundColor: surface, color: accent, overflow: 'hidden', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, fontFamily: fonts.medium, fontSize: 11 }}>{tag}</Text>)}</View>}
    <View style={{ borderTopWidth: 1, borderColor: border, paddingTop: 14, gap: 12 }}>
      {(locality || pickupFallback) && row('map-pin', locality || pickupFallback!)}
      {row('calendar', `Donor-declared use-by: ${foodDate(food.useBy)}`)}
      <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: dark ? '#332819' : '#FFF4DF' }}><Feather name="clock" size={15} color={dark ? darkTheme.warning : '#9A4A00'} /><Expiry useBy={food.useBy} compact={false} color={dark ? darkTheme.warning : '#9A4A00'} /></View>
    </View>
    {showSafety && <Text style={{ fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, color: secondary }}>Food safety verification required before distribution.</Text>}
  </View>;
}
