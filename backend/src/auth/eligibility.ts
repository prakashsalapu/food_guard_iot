import { env } from '../config/env.js';
export function operationalEligibility(user: { approval: string; role: string; verified: boolean }) {
  if (user.approval === 'SUSPENDED') return false;
  if (['DONOR', 'VOLUNTEER', 'ORPHANAGE'].includes(user.role))
    return user.approval === 'APPROVED' || (user.approval === 'PENDING' && (user.verified || env.TEMPORARY_RELAX_EMAIL_POLICY));
  return user.role === 'ADMIN' && user.approval === 'APPROVED';
}
