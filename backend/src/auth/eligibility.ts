export function operationalEligibility(user: { approval: string; role: string; verified: boolean }) {
  if (user.approval === 'SUSPENDED') return false;
  if (['DONOR', 'VOLUNTEER', 'ORPHANAGE'].includes(user.role))
    return user.approval === 'APPROVED' || (user.approval === 'PENDING' && user.verified);
  return user.role === 'ADMIN' && user.approval === 'APPROVED';
}
