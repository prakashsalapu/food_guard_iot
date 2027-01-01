import { ScrollView, Text } from '@/components/foodguard/ThemedNative';
import { StyleSheet } from 'react-native';
import { Card } from '@/components/foodguard/Card';
import { theme } from '@/constants/foodguard';
import { applicationVersion, applicationBuild } from '@/lib/app-version';
export default function Explore() { return <ScrollView screenBackground contentContainerStyle={styles.content}><Card><Text style={styles.heading}>Food for the community</Text><Text style={styles.body}>FoodGuard connects donors, recipient organizations and volunteers through a shared food donation workflow.</Text><Text style={styles.body}>Version {applicationVersion} (build {applicationBuild})</Text></Card></ScrollView>; }
const styles = StyleSheet.create({ content: { padding: 24 }, heading: { color: theme.colors.text, fontSize: 22, fontWeight: '700' }, body: { color: theme.colors.muted, fontSize: 16, lineHeight: 24 } });
