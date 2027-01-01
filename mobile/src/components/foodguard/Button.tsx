import { useFoodguardAppearance } from '@/lib/appearance';
import { buttonColors } from '@/constants/native-theme';
import { Pressable, Text } from '@/components/foodguard/ThemedNative';
import { StyleSheet } from 'react-native';
import { theme } from '@/constants/foodguard';
export function Button({ label, onPress }: { label: string; onPress: () => void }) { return <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}><Text style={styles.label}>{label}</Text></Pressable>; }
const styles = StyleSheet.create({ button: { backgroundColor: theme.colors.primary, borderRadius: 8, padding: 16, alignItems: 'center' }, label: { color: 'white', fontWeight: '700' } });

export function Action({
  title,
  onPress,
  disabled = false,
  destructive = false,
  primary = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  primary?: boolean;
}) {
  const { dark } = useFoodguardAppearance();
  const colors = dark ? buttonColors.dark : buttonColors.light;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ minHeight: 46, borderRadius: 11, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: destructive ? 'transparent' : primary ? (pressed ? colors.pressed : colors.primary) : (pressed ? colors.secondaryPressed : colors.secondary), borderWidth: destructive || !primary ? 1 : 0, borderColor: destructive ? colors.danger : colors.border, opacity: disabled ? 0.5 : 1 })}><Text style={{ fontFamily: 'Inter-SemiBold', fontSize: 13, textAlign: 'center', color: destructive ? colors.danger : primary ? colors.primaryText : colors.text }}>{title}</Text></Pressable>;

}
