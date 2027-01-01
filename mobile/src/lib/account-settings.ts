export const accountSettingsSections = [
  { id: 'profile', label: 'My Profile', icon: 'user' },
  { id: 'security', label: 'Security', icon: 'shield' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'privacy', label: 'Privacy', icon: 'lock' },
  { id: 'appearance', label: 'Appearance', icon: 'sun' },
] as const;
export type AccountSection = (typeof accountSettingsSections)[number]['id'];
export function accountSectionDestination(section: AccountSection) {
  return section === 'security' ? '/account/security' : null;
}

export function accountMenuColors(dark: boolean, role?: string) {
  return { label: dark ? '#f0f4f1' : '#234d32', icon: dark ? '#a6b2aa' : role === 'DONOR' ? '#668072' : '#27603b' };
}


export function donorProfileFieldErrors(name: string, phone: string): { displayName?: string; adultContact?: string } {
  const errors: { displayName?: string; adultContact?: string } = {};
  if (!name.trim() || name.trim().length > 160) errors.displayName = 'Enter a display name.';
  if (!/^(?:\+91)?[6-9]\d{9}$/.test(phone.trim())) errors.adultContact = 'Enter a valid 10-digit Indian mobile number, optionally prefixed with +91.';
  return errors;
}


export function visibleAccountSessions<T extends { current: boolean }>(sessions: readonly T[], limitToFive: boolean): T[] {
  const ordered = [...sessions].sort((a, b) => Number(b.current) - Number(a.current));
  return limitToFive ? ordered.slice(0, 5) : ordered;
}
