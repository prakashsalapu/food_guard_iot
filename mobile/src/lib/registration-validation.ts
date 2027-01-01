export type RegistrationField = 'role' | 'email' | 'password' | 'confirmation' | 'code' | 'displayName' | 'adultContact' | 'servicePoint' | 'policyAccepted' | 'address';
export function fieldErrors(details: { field: string; message: string }[]): Partial<Record<RegistrationField, string>> {
  const errors: Partial<Record<RegistrationField, string>> = {};
  const allowed = ['role', 'email', 'password', 'confirmation', 'code', 'displayName', 'adultContact', 'servicePoint', 'policyAccepted', 'address'];
  for (const detail of details) {
    const field = detail.field.startsWith('servicePoint.') ? 'servicePoint' : detail.field;
    if (allowed.includes(field)) errors[field as RegistrationField] = detail.message;
  }
  return errors;
}
export function acceptableAccuracy(value: number | null): boolean { return value !== null && Number.isFinite(value) && value >= 0 && value <= 50; }
export function passwordError(value: string): string | undefined {
  if (value.length < 8) return 'Use at least 8 characters.';
  const bytes = Array.from(value).reduce((sum, char) => { const cp = char.codePointAt(0)!; return sum + (cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4); }, 0);
  if (bytes > 72) return 'Use at most 72 UTF-8 bytes.';
  if (!/[A-Z]/.test(value)) return 'Include an uppercase letter.';
  if (!/[a-z]/.test(value)) return 'Include a lowercase letter.';
  if (!/[0-9]/.test(value)) return 'Include a number.';
  if (!/[^A-Za-z0-9\s]/.test(value)) return 'Include a special character.';
  return undefined;
}
export function confirmedLocation(value: { point: { lat: number; lng: number }; address: string } | null): boolean {
  return !!value && Number.isFinite(value.point.lat) && Math.abs(value.point.lat) <= 90 && Number.isFinite(value.point.lng) && Math.abs(value.point.lng) <= 180 && !!value.address.trim() && value.address.length <= 500;
}
