let origin: string | null = null;
export function rememberProfileOrigin(path: string) { origin = path; }
export function takeProfileReturn(path: string): boolean {
  if (origin !== path) return false;
  origin = null;
  return true;
}
export function clearProfileReturn() { origin = null; }
