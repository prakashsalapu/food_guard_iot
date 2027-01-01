import type { ComponentProps } from 'react';
import { Feather as NativeFeather } from '@expo/vector-icons';
import { useFoodguardAppearance } from '@/lib/appearance';
import { palette } from './ThemedNative';
import { lightColor } from '@/lib/theme-colors';

export function Feather({ color, ...props }: ComponentProps<typeof NativeFeather>) {
  const { dark } = useFoodguardAppearance();
  return <NativeFeather {...props} color={(dark ? palette(color, 'text') : lightColor(color, 'text')) as typeof color} />;
}
