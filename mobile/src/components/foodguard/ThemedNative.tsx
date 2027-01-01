import { createContext, forwardRef, useContext, type ComponentProps, type ElementRef } from 'react';
import { ActivityIndicator as NativeActivityIndicator, ImageBackground as NativeImageBackground, KeyboardAvoidingView as NativeKeyboardAvoidingView, Pressable as NativePressable, ScrollView as NativeScrollView, StyleSheet, Text as NativeText, TextInput as NativeTextInput, View as NativeView, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView as NativeSafeAreaView } from 'react-native-safe-area-context';
import { useFoodguardAppearance } from '@/lib/appearance';
import { lightColor, palette } from '@/lib/theme-colors';
import { darkTheme, lightTheme, fonts } from '@/constants/native-theme';
export { palette } from '@/lib/theme-colors';

type Style = ViewStyle | TextStyle;
const NestedText = createContext(false);
function textFont(style: StyleProp<TextStyle>, nested: boolean): TextStyle | undefined {
  const flat = StyleSheet.flatten(style);
  if (nested && !flat?.fontFamily && !flat?.fontWeight) return undefined;
  const weight = flat?.fontWeight;
  const family = flat?.fontFamily ?? '';
  const bold = weight === 'bold' || Number(weight) >= 700 || /bold/i.test(family) && !/semi/i.test(family);
  const semibold = Number(weight) >= 600 || /semi/i.test(family);
  const medium = Number(weight) >= 500 || /medium/i.test(family);
  return { fontFamily: bold ? fonts.bold : semibold ? fonts.semibold : medium ? fonts.medium : fonts.regular, fontWeight: 'normal' };
}
function themed<T extends Style>(style: StyleProp<T>, dark: boolean): StyleProp<T> {
  if (!style) return style;
  const flat = StyleSheet.flatten(style);
  if (!flat) return style;
  const next = { ...flat } as Record<string, unknown>;
  for (const key of Object.keys(next)) {
    const map = dark ? palette : lightColor;
    if (key === 'color' || key === 'textDecorationColor') next[key] = map(next[key], 'text');
    else if (key === 'backgroundColor') next[key] = map(next[key], 'background');
    else if (key.toLowerCase().includes('border') && key.toLowerCase().includes('color')) next[key] = map(next[key], 'border');
  }
  return next as T;
}
export const Text = forwardRef<ElementRef<typeof NativeText>, ComponentProps<typeof NativeText>>(function Text({style,...props}, ref) {
  const {dark} = useFoodguardAppearance();
  const nested = useContext(NestedText);
  return <NestedText.Provider value><NativeText ref={ref} {...props} style={[dark && !nested && {color:darkTheme.text},themed(style,dark),textFont(style,nested)]}/></NestedText.Provider>;
});
export const View = forwardRef<ElementRef<typeof NativeView>, ComponentProps<typeof NativeView>>(function View({style,...props}, ref) {
  const {dark} = useFoodguardAppearance(); return <NativeView ref={ref} {...props} style={themed(style,dark)}/>;
});
export const ScrollView = forwardRef<ElementRef<typeof NativeScrollView>, ComponentProps<typeof NativeScrollView> & { screenBackground?: boolean }>(function ScrollView({style,contentContainerStyle,screenBackground,children,...props}, ref) {
  const {dark} = useFoodguardAppearance(); return <NativeScrollView ref={ref} {...props} style={[themed(style,dark),screenBackground && {backgroundColor: dark ? darkTheme.background : lightTheme.background}]} contentContainerStyle={themed(contentContainerStyle,dark)}>{children}</NativeScrollView>;
});
export const Pressable = forwardRef<ElementRef<typeof NativeView>, ComponentProps<typeof NativePressable>>(function Pressable({style,...props}, ref) {
  const {dark} = useFoodguardAppearance(); return <NativePressable ref={ref} {...props} style={typeof style === 'function' ? state => themed(style(state),dark) : themed(style,dark)}/>;
});
export const TextInput = forwardRef<ElementRef<typeof NativeTextInput>, ComponentProps<typeof NativeTextInput>>(function TextInput({style,placeholderTextColor,...props}, ref) {
  const {dark} = useFoodguardAppearance(); const adapted = themed(style, dark); const background = StyleSheet.flatten(adapted)?.backgroundColor; return <NativeTextInput ref={ref} {...props} placeholderTextColor={dark ? darkTheme.muted : placeholderTextColor} style={[dark && {color:darkTheme.text,backgroundColor:darkTheme.input},adapted,dark && background === darkTheme.card && {backgroundColor:darkTheme.input},textFont(style,false)]}/>;
});
export const SafeAreaView = forwardRef<ElementRef<typeof NativeSafeAreaView>, ComponentProps<typeof NativeSafeAreaView>>(function SafeAreaView({style,...props}, ref) {
  const {dark} = useFoodguardAppearance(); return <NativeSafeAreaView ref={ref} {...props} style={themed(style,dark)}/>;
});
export const ImageBackground = forwardRef<ElementRef<typeof NativeImageBackground>, ComponentProps<typeof NativeImageBackground>>(function ImageBackground({style,...props}, ref) {
  const {dark} = useFoodguardAppearance(); return <NativeImageBackground ref={ref} {...props} style={themed(style,dark)}/>;
});
export const KeyboardAvoidingView = forwardRef<ElementRef<typeof NativeKeyboardAvoidingView>, ComponentProps<typeof NativeKeyboardAvoidingView>>(function KeyboardAvoidingView({style,...props}, ref) {
  const {dark} = useFoodguardAppearance(); return <NativeKeyboardAvoidingView ref={ref} {...props} style={themed(style,dark)}/>;
});
export function ActivityIndicator({color,...props}: ComponentProps<typeof NativeActivityIndicator>) {
  const {dark} = useFoodguardAppearance(); return <NativeActivityIndicator {...props} color={dark ? palette(color, 'text') as typeof color : color}/>;
}
