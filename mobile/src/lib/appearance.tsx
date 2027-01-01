import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { parseAppearance, resolveDark, type AppearancePreference } from './preferences';
export type { AppearancePreference } from './preferences';
const key = 'foodguard.appearance.v1';
type AppearanceContextValue = { preference: AppearancePreference; dark: boolean; ready: boolean; setPreference: (value: AppearancePreference) => Promise<void> };
const AppearanceContext = createContext<AppearanceContextValue | null>(null);
export function useOptionalFoodguardAppearance() { return useContext(AppearanceContext); }
export function useFoodguardAppearance() { const value = useContext(AppearanceContext); if (!value) throw new Error('Missing appearance provider'); return value; }
export function AppearanceProvider({ children }: PropsWithChildren) {
  const scheme = useColorScheme();
  const [preference, setPreferenceState] = useState<AppearancePreference>('system');
  const [ready, setReady] = useState(false);
  useEffect(() => { let active = true; void SecureStore.getItemAsync(key).then(value => { if (active) { setPreferenceState(parseAppearance(value)); setReady(true); } }).catch(() => { if (active) setReady(true); }); return () => { active = false; }; }, []);
  const setPreference = useCallback(async (value: AppearancePreference) => { await SecureStore.setItemAsync(key, value); setPreferenceState(value); }, []);
  const dark = resolveDark(preference, scheme);
  const value = useMemo(() => ({ preference, dark, ready, setPreference }), [preference, dark, ready, setPreference]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
