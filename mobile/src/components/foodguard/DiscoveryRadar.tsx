import { View } from '@/components/foodguard/ThemedNative';
import { Feather } from '@/components/foodguard/ThemedFeather';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

export function DiscoveryRadar({ searching, dark, size = 230, centerSize = 76 }: { searching: boolean; dark: boolean; size?: number; centerSize?: number }) {
  const [progress] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReducedMotion(value); });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => { active = false; listener.remove(); };
  }, []);
  useEffect(() => {
    if (!searching || reducedMotion) return;
    const animations = progress.map((value, index) => Animated.sequence([
      Animated.delay(index * 300),
      Animated.loop(Animated.timing(value, { toValue: 1, duration: 1800, easing: Easing.out(Easing.ease), useNativeDriver: true, isInteraction: false })),
    ]));
    animations.forEach(animation => animation.start());
    return () => { animations.forEach(animation => animation.stop()); progress.forEach(value => value.setValue(0)); };
  }, [searching, reducedMotion, progress]);
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, marginBottom: size === 230 ? 24 : 16, alignItems: 'center', justifyContent: 'center' }}>
    {[size, size * 0.75, size * 0.5].map((ring, index) => <Animated.View key={ring} style={{ position: 'absolute', width: ring, height: ring, borderRadius: ring / 2, borderWidth: 1, borderColor: dark ? '#25332a' : '#dfece2', ...(searching && !reducedMotion ? { opacity: progress[index].interpolate({ inputRange: [0, 1], outputRange: [0.8, 0.05] }), transform: [{ scale: progress[index].interpolate({ inputRange: [0, 1], outputRange: [0.68, 1.12] }) }] } : {}) }} />)}
    <View style={{ width: centerSize, height: centerSize, borderRadius: centerSize / 2, borderWidth: 6, borderColor: '#86d7a3', backgroundColor: '#087043', alignItems: 'center', justifyContent: 'center' }}><Feather name="map-pin" size={34} color="#fff" /></View>
  </View>;
}
