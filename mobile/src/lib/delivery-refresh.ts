/** React state updates do not synchronously lock a double-tapped action. */
export function createDeliveryMutationGate() {
  let busy = false;
  return {
    get busy() { return busy; },
    acquire() { if (busy) return false; busy = true; return true; },
    release() { busy = false; },
  };
}

export async function refreshCommittedDelivery<T extends { data: { id: string } }>(id: string, load: () => Promise<T>, current: () => boolean, apply: (value: T) => void): Promise<void> {
  const value = await load();
  if (current() && value.data.id === id) apply(value);
}

export function deliveryPrimaryAction(actions: string[], arrivalPhase?: string): 'pickup-arrival' | 'pickup' | 'transit' | 'destination-arrival' | 'receipt' | undefined {
  if (actions.includes('heading') || actions.includes('pickup')) return actions.includes('pickup') && arrivalPhase === 'pickup' ? 'pickup' : 'pickup-arrival';
  if (actions.includes('transit')) return 'transit';
  if (actions.includes('volunteer-receipt')) return arrivalPhase === 'dropoff' ? 'receipt' : 'destination-arrival';
  return undefined;
}

/** Let the volunteer complete the checklist before the short arrival window starts. */
export function canPreparePickup(actions: string[]): boolean {
  return actions.includes('heading') || actions.includes('pickup');
}
