export function launchState(busy: boolean, error: string | null, signedIn: boolean): 'loading' | 'retry' | 'login' | 'signed-in' {
  if (busy) return 'loading';
  if (signedIn) return 'signed-in';
  if (error) return 'retry';
  return 'login';
}

export function isStoredRefreshToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function requiresEmailVerification(user: { verified: boolean; verificationRequired?: boolean }): boolean {
  return !user.verified && user.verificationRequired !== false;
}

export function canEnterRoleWorkspace(user: { role: string; verified: boolean; approval: string; operational?: boolean; policyAccepted?: boolean; verificationRequired?: boolean }): boolean {
  if ((!user.verified && !(user.role === 'DONOR' && user.verificationRequired === false)) || user.approval === 'SUSPENDED') return false;
  if (user.role === 'ADMIN') return user.approval === 'APPROVED' && user.operational !== false;
  return ['DONOR', 'ORPHANAGE', 'VOLUNTEER'].includes(user.role) && user.policyAccepted !== false && (user.operational ?? (user.approval === 'APPROVED' || user.approval === 'PENDING'));
}
