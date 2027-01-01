export function donationWriteTarget(lot: { id: string; version: number } | undefined, requirementId?: string) {
  if (lot) return { path: '/v1/donations/' + encodeURIComponent(lot.id), method: 'PATCH' as const, expectedVersion: lot.version };
  if (requirementId) return { path: '/v1/food-requirements/' + encodeURIComponent(requirementId) + '/fulfil', method: 'POST' as const };
  return { path: '/v1/donations', method: 'POST' as const };
}

export function canWithdrawDonation(status: string, useBy: string, now: number) {
  const expiry = Date.parse(useBy);
  return ['AVAILABLE', 'RESERVED'].includes(status) && Number.isFinite(expiry) && expiry > now;
}
