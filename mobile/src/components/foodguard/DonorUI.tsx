import { Action } from './Button';
import { foodAmount, foodDate } from '@/lib/food-display';
import { Pressable, ScrollView, Text, View, ActivityIndicator } from '@/components/foodguard/ThemedNative';
import { useCallback, useMemo, useSyncExternalStore, type PropsWithChildren } from "react";
import { Image, StyleSheet, type ImageStyle, type StyleProp } from 'react-native';
import { Alert } from '@/components/foodguard/ThemedAlert';
import { router, usePathname, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useAuth } from "@/lib/auth";
import { ResourceState, resourceState } from '@/lib/resource-state';
import { useFoodguardAppearance } from '@/lib/appearance';
import { workspacePageTitle } from '@/lib/workspace-navigation';
import { darkTheme } from '@/constants/native-theme';
export { Action } from './Button';
export type Lot = {
  id: string;
  description: string;
  category: string;
  quantity: string;
  unit: string;
  status: string;
  useBy: string;
  preparedAt: string;
  pickupAddress?: string;
  foodTags: string[];
  photoId?: string | null;
};
export type Page<T> = { data: T[]; nextCursor: string | null };
export const human = (value: string) =>
  value
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (c) => c.toUpperCase());
export function Panel({
  title,
  children,
  compact = false,
  modal = false,
}: PropsWithChildren<{ title?: string; compact?: boolean; modal?: boolean }>) {
  const { dark } = useFoodguardAppearance();
  const admin = usePathname().startsWith('/admin');
  return (
    <View style={[s.card, admin && dark && { backgroundColor: '#1C1C1E', borderColor: '#303032' }, modal && dark && { backgroundColor: '#1C1C1E' }, compact && { padding: 12, gap: 10, borderWidth: 0 }]}>
      {title && <Text style={s.heading}>{title}</Text>}
      {children}
    </View>
  );
}
export function DashboardMetric({ label, value, icon, onPress }: { label: string; value: string | number; icon: 'package' | 'check-circle' | 'clock' | 'truck' | 'clipboard' | 'box'; onPress?: () => void }) {
  const { dark } = useFoodguardAppearance();
  const content = <><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={{ width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? darkTheme.elevated : '#eaf5ed' }}><Feather name={icon} size={22} color={dark ? darkTheme.accent : '#15803d'} /></View><Text style={s.title}>{value}</Text></View><Text style={[s.heading, { fontSize: 14 }]}>{label}</Text></>;
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={[s.card, { width: '48%', minHeight: 112, justifyContent: 'space-between' }]}>{content}</Pressable> : <View style={[s.card, { width: '48%', minHeight: 112, justifyContent: 'space-between' }]}>{content}</View>;
}
export function PageBody({ children }: PropsWithChildren) {
  return (
    <ScrollView
      screenBackground
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.page}
    >
      {children}
    </ScrollView>
  );
}
export function Heading({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  const { user } = useAuth();
  const path = usePathname();
  const params = useLocalSearchParams<{ view?: string; kind?: string; id?: string }>();
  const inHeader = workspacePageTitle(path, params) === title && !path.endsWith('/delivery');
  return (
    <View style={{ gap: 5 }}>
      {!inHeader && <Text style={s.kicker}>{user?.role ?? 'DONOR'} WORKSPACE</Text>}
      {!inHeader && <Text style={s.title}>{title}</Text>}
      <Text style={s.copy}>{subtitle}</Text>
    </View>
  );
}
export function useResource<T>(load: () => Promise<T>, _retainOnRefresh = true, resourceKey?: string) {
  const { user, getSessionGeneration, isCurrentSession } = useAuth();
  const owner = user?.id;
  const generation = getSessionGeneration();
  const localLoad = resourceKey ? undefined : load;
  const entry = useMemo(() => owner && resourceKey ? resourceState<T>(owner, generation, resourceKey) : new ResourceState<T>(), [owner, generation, resourceKey, localLoad]);
  const state = useSyncExternalStore(entry.subscribe, entry.snapshot, entry.snapshot);
  useFocusEffect(useCallback(() => {
    if (owner) void entry.refresh(load);
  }, [entry, load, owner]));
  const retry = useCallback(() => { if (owner && isCurrentSession(owner, generation)) void entry.refresh(load, true); }, [entry, load, owner, generation, isCurrentSession]);
  const replace = useCallback((next: T) => { if (owner && isCurrentSession(owner, generation)) entry.replace(next); }, [entry, owner, generation, isCurrentSession]);
  return { ...state, retry, replace };
}

export function Pending({
  error,
  retry,
}: {
  error: string;
  retry: () => void;
}) {
  return error ? (
    <Panel>
      <Text accessibilityRole="alert">{error}</Text>
      <Action title="Retry" onPress={retry} />
    </Panel>
  ) : (
    <ActivityIndicator color="#257348" />
  );
}
export function SignOut({ account = false }: { account?: boolean }) {
  const { logout } = useAuth();
  const signOut = () => {
          const result = logout();
          router.replace('/login');
          void result.then((status) => {
            if (status === 'local-only') Alert.alert('Signed out on this device', 'The server session could not be revoked.');
          }).catch((e) => Alert.alert('Sign out incomplete', e instanceof Error ? e.message : 'Could not clear stored credentials.'));
  };
  return account ? <Pressable accessibilityRole="button" onPress={signOut} style={{ alignSelf: 'flex-start', minHeight: 44, borderWidth: 1, borderColor: '#efd2ce', borderRadius: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}><Feather name="log-out" size={16} color="#b42318" /><Text style={{ color: '#b42318', fontFamily: 'Inter-SemiBold', fontSize: 13 }}>Log out</Text></Pressable> : <View><Action title="Sign out" onPress={signOut} /></View>;
}
export function FoodPhoto({ id, style }: { id: string; style?: StyleProp<ImageStyle> }) {
  const { request } = useAuth();
  const photo = useResource(
    useCallback(
      () =>
        request<string>("/v1/photos/" + encodeURIComponent(id) + "?width=256"),
      [request, id],
    ),
    true,
    '/v1/photos/' + encodeURIComponent(id) + '?width=256',
  );
  return photo.value ? (
    <Image
      source={{ uri: photo.value }}
      style={[s.photo, style]}
      accessibilityLabel="Food photo"
    />
  ) : (
    <Pending {...photo} />
  );
}
export function LotCard({ lot }: { lot: Lot }) {
  return (
    <Panel>
      {lot.photoId ? (
        <FoodPhoto id={lot.photoId} />
      ) : (
        <Text style={s.copy}>No food photo</Text>
      )}
      <Text style={s.kicker}>
        {human(lot.category)} · {human(lot.status)}
      </Text>
      <Text style={s.heading}>{lot.description}</Text>
      <Text style={s.copy}>
        {foodAmount(lot.quantity, lot.unit)} · Use by{" "}
        {foodDate(lot.useBy)}
      </Text>
      <Action
        title="View details →"
        onPress={() =>
          router.push({ pathname: "/donor/detail", params: { id: lot.id } })
        }
      />
    </Panel>
  );
}
export const s = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 28 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#dfe7df",
    padding: 16,
    backgroundColor: "#fff",
    gap: 10,
  },
  title: { fontFamily: "Jakarta-Bold", fontSize: 25, color: "#172b20" },
  heading: { fontFamily: "Jakarta-SemiBold", fontSize: 16, color: "#172b20" },
  kicker: {
    fontFamily: "Inter-SemiBold",
    letterSpacing: 1,
    fontSize: 10,
    color: "#4d7258",
  },
  copy: {
    fontFamily: "Inter-Regular",
    fontSize: 14,
    color: "#52665a",
    lineHeight: 21,
  },
  button: {
    backgroundColor: "#16452e",
    borderRadius: 12,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  btnText: { fontFamily: "Inter-SemiBold", color: "#fff", fontSize: 14 },
  input: {
    borderWidth: 1,
    borderColor: "#cbd8ce",
    backgroundColor: "#fff",
    borderRadius: 9,
    minHeight: 46,
    paddingHorizontal: 12,
    color: "#172b20",
    fontFamily: "Inter-Regular",
  },
  photo: { width: "100%", height: 132, borderRadius: 12 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  error: { color: "#9d2923", fontSize: 13 },
});
