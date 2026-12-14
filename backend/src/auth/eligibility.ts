import { env } from '../config/env.js';

export function operationalEligibility(user: { approval: string; role: string; verified: boolean }, skipApproval = env.DEV_SKIP_APPROVAL) {
  if (!user.verified || user.approval === 'SUSPENDED') return false;
  if (user.approval === 'APPROVED') return true;
  return skipApproval && ['DONOR', 'VOLUNTEER', 'ORPHANAGE'].includes(user.role);
}
