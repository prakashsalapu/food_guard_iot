export function operationalEligibility(user: { approval: string; role: string; verified: boolean }) {
  if (!user.verified || user.approval === 'SUSPENDED') return false;
  if (['DONOR', 'VOLUNTEER', 'ORPHANAGE'].includes(user.role)) return true;
  return user.role === 'ADMIN' && user.approval === 'APPROVED';
}
