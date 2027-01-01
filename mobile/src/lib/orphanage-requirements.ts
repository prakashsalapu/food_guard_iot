export function orphanageRequestsPath(requirementsEnabled: boolean) {
  return requirementsEnabled ? '/v1/food-requirements?summary=true&sort=latest' : '/v1/requests';
}

export function validRequirementInputs(quantity: string, unit: string, date: Date | undefined, now: number) {
  const amount = Number(quantity);
  return !!quantity.trim() && Number.isFinite(amount) && amount > 0 && (unit !== 'SERVING' || Number.isInteger(amount)) && !!date && Number.isFinite(date.getTime()) && date.getTime() > now;
}
