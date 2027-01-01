export function expiryText(useBy: string, now: number, compact = true) {
  const remaining = Date.parse(useBy) - now;
  if (!Number.isFinite(remaining)) return 'Use-by time unavailable';
  if (remaining <= 0) return compact ? 'Use-by passed' : 'Declared use-by time passed';
  const minutes = Math.ceil(remaining / 60000);
  return `${remaining <= 3600000 ? 'Urgent · ' : ''}${Math.floor(minutes / 60)}h ${minutes % 60}m ${compact ? 'left' : 'until declared use-by'}`;
}
