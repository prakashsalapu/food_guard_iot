import { View } from '@/components/foodguard/ThemedNative';
import { PropsWithChildren } from 'react';
import { StyleSheet } from 'react-native';
import { theme } from '@/constants/foodguard';
export function Card({ children }: PropsWithChildren) { return <View style={styles.card}>{children}</View>; }
const styles = StyleSheet.create({ card: { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1, borderRadius: theme.radius, padding: theme.spacing.lg, gap: theme.spacing.md } });
