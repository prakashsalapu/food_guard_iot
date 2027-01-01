export const darkTheme = {
  background: '#0C0D0E', header: '#0C0D0E', card: '#0D1412', elevated: '#111B17', input: '#111B17',
  border: '#26352F', text: '#F5F7F6', secondary: '#A6AFAB', muted: '#85878B',
  accent: '#46EAA0', button: '#16C76B', buttonText: '#050807', warning: '#F5B85C', error: '#FF777E',
} as const;
export const lightTheme = {
  background: '#CEE4D2', card: '#FFFFFF', primary: '#28683A', secondaryGreen: '#347544',
  text: '#152019', secondary: '#808780', border: '#DDE2DD', iconBackground: '#E5F2E7',
} as const;
export const fonts = { regular: 'Jakarta-Regular', medium: 'Jakarta-Medium', semibold: 'Jakarta-SemiBold', bold: 'Jakarta-Bold' } as const;
export const foodCardColors = {
  dark: { value: '#F5F7F6', secondary: '#A3ADA7', tags: { dietary: '#234D35', restrictions: '#3C4D2C', preparation: '#20483F' } },
} as const;
export const notificationColors = {
  dark: { card: darkTheme.card, unread: darkTheme.elevated, border: darkTheme.border, text: darkTheme.text, secondary: darkTheme.secondary, muted: darkTheme.muted, accent: darkTheme.accent, selected: '#123B28', icon: darkTheme.elevated },
  light: { card: lightTheme.card, unread: '#F4F8F4', border: lightTheme.border, text: lightTheme.text, secondary: '#606B63', muted: lightTheme.secondary, accent: lightTheme.primary, selected: lightTheme.iconBackground, icon: lightTheme.iconBackground },
} as const;
export const foodTagColors = {
  dark: { selected: { background: '#123B28', border: '#16C76B', text: '#46EAA0' }, unselected: { background: '#111B17', border: '#26352F', text: '#DCE5DF' } },
  light: { selected: { background: '#E5F2E7', border: '#28683A', text: '#28683A' }, unselected: { background: '#FFFFFF', border: '#DDE2DD', text: '#152019' } },
} as const;
export const profileColors = {
  dark: { sheet:darkTheme.background, card:'#0D1412', avatar:'#111B17', close:'#111B17', border:'#26352F', text:'#F5F7F6', secondary:'#A6AFAB', icon:'#A6AFAB', button:'#16C76B', buttonText:'#050807', logout:'#FF777E' },
  light: { sheet:lightTheme.background, card:lightTheme.card, avatar:lightTheme.iconBackground, close:lightTheme.iconBackground, border:lightTheme.border, text:lightTheme.text, secondary:lightTheme.secondary, icon:lightTheme.primary, button:lightTheme.primary, buttonText:'#FFFFFF', logout:'#B42318' },
} as const;

export const buttonColors = {
  dark: { primary: '#16834F', pressed: '#126B41', primaryText: '#FFFFFF', secondary: '#252527', secondaryPressed: '#303032', border: '#363638', text: '#F5F5F5', selected: '#203D2D', icon: '#76B994', danger: '#FF777E' },
  light: { primary: '#16834F', pressed: '#126B41', primaryText: '#FFFFFF', secondary: '#F3F5F3', secondaryPressed: '#E5EAE6', border: '#CBD5CD', text: '#152019', selected: '#DFEDE3', icon: '#427A57', danger: '#B42318' },
} as const;
