import { useEffect, useState } from 'react';
export function expiryText(useBy: string, now: number) {
  const remaining = Date.parse(useBy) - now;
  if (!Number.isFinite(remaining)) return 'Use-by time unavailable';
  if (remaining <= 0) return 'Declared use-by time passed';
  const minutes = Math.ceil(remaining / 60000);
  return `${remaining <= 3600000 ? 'Urgent · ' : ''}${Math.floor(minutes / 60)}h ${minutes % 60}m until declared use-by`;
}
export function ExpiryCountdown({
  useBy,
  compact = false,
}: {
  useBy: string;
  compact?: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const text = expiryText(useBy, now);
  const display = compact
    ? text
        .replace(' until declared use-by', ' left')
        .replace('Declared use-by time passed', 'Use-by passed')
    : text;
  return (
    <span title="Based on the donor's declared use-by time. This countdown does not establish food safety.">
      {display}
    </span>
  );
}
