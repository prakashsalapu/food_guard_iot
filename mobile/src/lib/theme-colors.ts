import { darkTheme, lightTheme } from '../constants/native-theme.ts';
export type ThemeColorKind = 'text' | 'background' | 'border';
export function lightColor(value: unknown, kind: ThemeColorKind): unknown {
  if (typeof value !== 'string') return value;
  const key = value.toLowerCase();
  if (kind === 'border') return ['#dfe7df','#dce6dc','#e3eadf','#e2e8e4','#e5e4d6','#e1eadb','#e1e9dc','#cbd8ce','#cbd9d0','#ced8cb','#e6ece4','#edf1ec','#e4e0cf','#d9e3de'].includes(key) ? lightTheme.border : value;
  if (kind === 'text') {
    if (['#172b20','#172b24','#18251b','#1b2c23','#142d20','#203d2b'].includes(key)) return lightTheme.text;
    if (['#52665a','#52655a','#5f7066','#687569','#66736b','#55685c','#4b6358'].includes(key)) return lightTheme.secondary;
    if (['#153d29','#16452e','#15803d','#087043','#14532d','#2c6139','#065f46'].includes(key)) return lightTheme.primary;
    if (key === '#047857') return lightTheme.secondaryGreen;
    return value;
  }
  if (['#f7f9f5','#f8faf9','#fbf8ef','#eaf3eb'].includes(key)) return lightTheme.background;
  if (['#eaf5ed','#e7f4ec','#f0f5ef','#e8f5e9','#eaf7d3'].includes(key)) return lightTheme.iconBackground;
  if (['#16452e','#153d29','#15803d','#065f46'].includes(key)) return lightTheme.primary;
  return value;
}
const text: Record<string,string> = {
  '#172b20':'#f0f4f1','#172b24':'#f0f4f1','#18251b':'#f0f4f1','#1b2c23':'#f0f4f1',
  '#153d29':'#f0f4f1','#15382a':'#f0f4f1','#163f29':'#f0f4f1','#244532':'#f0f4f1','#264833':'#f0f4f1',
  '#334735':'#a6b2aa','#334b3b':'#a6b2aa','#405849':'#a6b2aa','#4d7258':'#a6b2aa','#52665a':'#a6b2aa',
  '#52655a':'#a6b2aa','#5c8d4b':'#a6b2aa','#53745f':'#a6b2aa','#5f7066':'#a6b2aa','#687569':'#a6b2aa','#667b6b':'#a6b2aa','#4b6358':'#a6b2aa','#4b5e4f':'#a6b2aa','#55685c':'#a6b2aa',
  '#14532d':'#a0e5b7','#176239':'#a0e5b7','#087142':'#8fd4a5','#15803d':'#8fd4a5',
  '#a12222':'#ffb8b2','#9d2923':'#ffb8b2','#9a4a00':'#ffd18a','#914800':'#ffd18a',
};
const background: Record<string,string> = {
  '#fff':'#121412','#ffffff':'#121412','#fffef9':'#121412','#f8faf9':'#20231f','#f7f9f5':'#20231f',
  '#fbf8ef':'#20231f','#fafcfb':'#1e211e','#f4f6f4':'#252a25','#f3f5f0':'#252a25','#f1f7ed':'#252a25',
  '#f1f4ee':'#252a25','#f8faf5':'#20231f','#f3f8f1':'#20231f','#edf9f1':'#203b29','#eef1ed':'#252a25','#f0f4ed':'#252a25','#f8f8e9':'#252a25',
  '#f8f1dc':'#252a25','#fff9e9':'#252a25','#fff2de':'#49351d','#fff0dc':'#49351d','#fcebed':'#4a2928',
  '#f3f8da':'#203b29','#eff7ec':'#203b29','#f1f8f0':'#203b29','#e8f4e6':'#203b29',
  '#e8f5e9':'#203b29','#eaf5ed':'#203b29','#e1f3dc':'#203b29','#e3f2e8':'#203b29','#eaf7d3':'#203b29',
  '#e7f2da':'#203b29','#edf6e7':'#202923','#f5faef':'#203b29','#eff5e8':'#203b29',
  '#f0f6e8':'#203b29','#f0f5ef':'#203b29','#dceee1':'#203b29','#ecf5e7':'#203b29',
};
const border: Record<string,string> = Object.fromEntries(['#dfe7df','#dce6dc','#e3eadf','#e2e8e4','#e5e4d6','#e1eadb','#e1e9dc','#cbd8ce','#cbd9d0','#ced8cb','#e6ece4','#edf1ec','#b9c9c0','#d9e3de','#dce9d9','#e4e0cf'].map(c=>[c,'#303630']));
export function darkColor(value: unknown, kind: ThemeColorKind): unknown {
  if (typeof value !== 'string') return value;
  const key = value.toLowerCase();
  return (kind === 'text' ? text : kind === 'background' ? background : border)[key] ?? value;
}

/** Adapts the existing light and legacy dark colors without changing status colors. */
export function palette(value: unknown, kind: ThemeColorKind): unknown {
  const adapted = darkColor(value, kind);
  if (typeof adapted !== 'string') return adapted;
  const key = adapted.toLowerCase();
  if (kind === 'border') return ['#303630', '#303a33', '#78857b', '#b9cebe', '#a7bbb0', '#dce9dd', '#e1e7e2', '#e5ece1', '#dbe8d0'].includes(key) ? darkTheme.border : adapted;
  if (kind === 'text') return ({
    '#f0f4f1': darkTheme.text, '#173b2a': darkTheme.text, '#203d2b': darkTheme.text,
    '#304e3c': darkTheme.text, '#142d20': darkTheme.text, '#405549': darkTheme.secondary,
    '#425f3c': darkTheme.secondary, '#a6b2aa': darkTheme.secondary, '#607267': darkTheme.secondary,
    '#7d9684': darkTheme.muted, '#718478': darkTheme.muted, '#929e96': darkTheme.muted,
    '#a0e5b7': darkTheme.accent, '#8fd4a5': darkTheme.accent, '#087043': darkTheme.accent,
    '#165b30': darkTheme.accent, '#2c6139': darkTheme.accent, '#174c33': darkTheme.accent,
    '#4d7a51': darkTheme.accent, '#355c2a': darkTheme.accent, '#779f61': darkTheme.accent,
    '#ffb8b2': darkTheme.error, '#b91c1c': darkTheme.error, '#ffd18a': darkTheme.warning,
  } as Record<string, string>)[key] ?? adapted;
  return ({
    '#121412': darkTheme.card, '#20231f': darkTheme.card, '#1e211e': darkTheme.input,
    '#252a25': darkTheme.card, '#203b29': darkTheme.elevated, '#16452e': darkTheme.button,
    '#153d29': darkTheme.button, '#126b48': darkTheme.button, '#e1f1d4': darkTheme.elevated,
    '#fff8f8': '#4a2928',
    '#007d47': '#050807', '#eaf3eb': darkTheme.background, '#fbfcfb': darkTheme.input,
  } as Record<string, string>)[key] ?? adapted;
}
