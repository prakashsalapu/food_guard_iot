export function keepClaimKey(status: number | undefined) {
  return status === undefined || status >= 500 || status === 408 || status === 429;
}
