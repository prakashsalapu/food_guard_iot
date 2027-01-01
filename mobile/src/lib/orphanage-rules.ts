export function canRequestFood(lot: { status: string; availability?: string | null; useBy: string }, now: number): boolean {
  const deadline = Date.parse(lot.useBy);
  return lot.status === 'AVAILABLE' && !lot.availability && Number.isFinite(deadline) && deadline > now;
}

export function canCancelReservation(requestStatus: string, deliveryStatus?: string): boolean {
  return requestStatus === 'ACCEPTED' && !!deliveryStatus && ['AWAITING_CLAIM', 'ASSIGNED'].includes(deliveryStatus);
}
