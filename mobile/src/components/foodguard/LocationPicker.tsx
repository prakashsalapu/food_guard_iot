import { Pressable, Text, TextInput, View, ActivityIndicator } from '@/components/foodguard/ThemedNative';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import * as Location from 'expo-location';
import { theme } from '@/constants/foodguard';
import { acceptableAccuracy } from '@/lib/registration-validation';
import { useFoodguardAppearance } from '@/lib/appearance';

export type ConfirmedLocation = { point: { lat: number; lng: number }; address: string };
type Coordinates = { latitude: number; longitude: number };
export function LocationPicker({ value, onChange, error, label = "Service location", compact = false, donationStyle = false }: { value: ConfirmedLocation | null; onChange: (value: ConfirmedLocation | null) => void; error?: string; label?: string; compact?: boolean; donationStyle?: boolean }) {
  const { dark } = useFoodguardAppearance();
  const [focused,setFocused] = useState(false);
  const styles = donationStyle && dark ? {...baseStyles,root:{gap:12},label:{...baseStyles.label,color:'#ABABAE'},input:{...baseStyles.input,minHeight:46,backgroundColor:'#252527',borderColor:focused?'#427A57':'#303032',color:'#F5F5F5'},secondary:{...baseStyles.secondary,backgroundColor:'#252527',borderColor:'#303032'},actionText:{...baseStyles.actionText,color:'#ABABAE'},hint:{...baseStyles.hint,color:'#ABABAE'},address:{...baseStyles.address,color:'#F5F5F5'}} : baseStyles;
  const [locationOpen, setLocationOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [point, setPoint] = useState<Coordinates | null>(value ? { latitude: value.point.lat, longitude: value.point.lng } : null);
  const [address, setAddress] = useState(value?.address ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const version = useRef(0);
  const work = useRef(false);
  useEffect(() => () => { version.current++; }, []);
  async function permission() {
    const result = await Location.requestForegroundPermissionsAsync();
    if (result.status !== 'granted') throw new Error('Allow location access in your device settings to use location search or GPS.');
  }
  async function resolve(candidate: Coordinates, request: number) {
    if (!Number.isFinite(candidate.latitude) || !Number.isFinite(candidate.longitude) || Math.abs(candidate.latitude) > 90 || Math.abs(candidate.longitude) > 180) throw new Error('The selected location is invalid. Try another place.');
    if (request !== version.current) return;
    setPoint(candidate); setAddress(''); onChange(null);
    const [found] = await Location.reverseGeocodeAsync(candidate);
    if (request !== version.current) return;
    const text = found && [...new Set([found.name, found.street, found.district, found.city, found.region, found.postalCode, found.country].filter((v): v is string => typeof v === 'string' && !!v.trim()))].join(', ');
    if (!text || text.length > 500) throw new Error('Could not find an address for this pin. Try another location.');
    setAddress(text); setMessage('Check the address and pin before confirming.');
  }
  async function run(action: 'gps' | 'search' | 'pin', selected?: Coordinates) {
    if (work.current) return;
    work.current = true; const request = ++version.current; setBusy(true); setMessage('Finding the address...'); onChange(null);
    try {
      await permission();
      let candidate = selected;
      if (action === 'gps') {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let result: Location.LocationObject;
        try { result = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Location request timed out. Try again.')), 15000); })]); }
        finally { if (timer) clearTimeout(timer); }
        if (!acceptableAccuracy(result.coords.accuracy)) throw new Error('GPS accuracy is too low. Move to an open area and try again.');
        candidate = { latitude: result.coords.latitude, longitude: result.coords.longitude };
      } else if (action === 'search') {
        if (query.trim().length < 3) throw new Error('Enter at least 3 characters to search.');
        const [found] = await Location.geocodeAsync(query.trim());
        if (!found) throw new Error('No location found. Try a nearby village or landmark.');
        candidate = { latitude: found.latitude, longitude: found.longitude };
      }
      if (!candidate) throw new Error('Choose a location first.');
      await resolve(candidate, request);
    } catch (failure) { if (request === version.current) { setAddress(''); setMessage(failure instanceof Error ? failure.message : 'Location is unavailable. Please try again.'); } }
    finally { work.current = false; if (request === version.current) setBusy(false); }
  }
  if (compact && value && !locationOpen) return <View style={styles.root}><Text style={styles.label}>Address</Text><Text style={styles.input}>{value.address}</Text><Pressable accessibilityRole="button" onPress={() => setLocationOpen(true)}><Text style={[styles.actionText, dark && { color: donationStyle ? '#82B394' : '#a0e5b7' }]}>Location confirmed  Change</Text></Pressable></View>;
  return <View style={styles.root}>
    <Text style={styles.label}>{label}</Text>
    <TextInput onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} accessibilityLabel="Search address" value={query} onChangeText={setQuery} placeholder="Search address, village or landmark" placeholderTextColor="#82948b" style={styles.input} returnKeyType="search" onSubmitEditing={() => { void run('search'); }} />
    <View style={styles.actions}><Pressable accessibilityRole="button" disabled={busy} onPress={() => { void run('search'); }} style={styles.secondary}><Text style={[styles.actionText, compact && dark && { color: donationStyle ? '#82B394' : '#a0e5b7' }]}>Search</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={() => { void run('gps'); }} style={styles.secondary}><Text style={[styles.actionText, compact && dark && { color: donationStyle ? '#82B394' : '#a0e5b7' }]}>Use current location</Text></Pressable></View>
    {point && <><Text style={styles.hint}>Tap the map or move the pin to adjust the location.</Text><MapView userInterfaceStyle={dark ? 'dark' : 'light'} style={styles.map} region={{ ...point, latitudeDelta: 0.012, longitudeDelta: 0.012 }} onPress={event => { void run('pin', event.nativeEvent.coordinate); }}><Marker coordinate={point} draggable onDragEnd={event => { void run('pin', event.nativeEvent.coordinate); }} /></MapView></>}
    {busy && <ActivityIndicator color={theme.colors.primary} />}
    {!!address && <Text style={styles.address}>{address}</Text>}
    {!!message && <Text accessibilityRole="alert" style={styles.hint}>{message}</Text>}
    {point && !!address && <Pressable accessibilityRole="button" disabled={busy} onPress={() => { onChange({ point: { lat: point.latitude, lng: point.longitude }, address }); if (compact) setLocationOpen(false); }} style={styles.secondary}><Text style={[styles.actionText, compact && dark && { color: donationStyle ? '#82B394' : '#a0e5b7' }]}>{value ? 'Location confirmed' : 'Confirm location'}</Text></Pressable>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </View>;
}
const baseStyles = StyleSheet.create({ root: { gap: 10 }, label: { color: theme.colors.text, fontWeight: '700', fontSize: 14 }, input: { minHeight: 48, borderWidth: 1, borderColor: '#b9c9c0', borderRadius: 10, paddingHorizontal: 12, color: theme.colors.text, fontSize: 15 }, actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' }, secondary: { borderWidth: 1, borderColor: theme.colors.accent, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center' }, actionText: { color: theme.colors.primary, fontWeight: '700' }, map: { height: 230, borderRadius: 12, width: '100%' }, hint: { color: theme.colors.muted, fontSize: 13, lineHeight: 19 }, address: { color: theme.colors.text, lineHeight: 21 }, error: { color: '#a12222', fontSize: 13 } });
