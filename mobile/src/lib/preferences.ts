export type AppearancePreference = 'system' | 'light' | 'dark';
export function parseAppearance(value: string | null): AppearancePreference { return value === 'dark' || value === 'light' ? value : 'system'; }
export function resolveDark(preference: AppearancePreference, system: 'light' | 'dark' | null | undefined): boolean { return preference === 'dark' || (preference === 'system' && system === 'dark'); }
export function soundEventIsEligible(event: { eventId?: unknown; ownerId?: unknown; createdAt?: unknown }, owner: string, since: number, now: number): boolean {
  if (event.ownerId !== owner || typeof event.eventId !== 'string' || !event.eventId || typeof event.createdAt !== 'string') return false;
  const timestamp = Date.parse(event.createdAt);
  return Number.isFinite(timestamp) && timestamp >= since && timestamp >= now - 60000 && timestamp <= now + 5000;
}

export function notificationTone(severity: unknown): 'critical' | 'normal' { return severity === 'CRITICAL' ? 'critical' : 'normal'; }
