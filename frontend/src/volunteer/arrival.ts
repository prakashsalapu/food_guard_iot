export type ArrivalState = { status: 'arrived' | 'away' | 'unavailable'; awayCount: number; updatedAt: number };
export function updateArrivalState(previous: ArrivalState, status: 'arrived' | 'away' | 'unavailable' | 'confirm', updatedAt: number): ArrivalState {
  if (status === 'away' && previous.status === 'arrived' && previous.awayCount === 0)
    return { ...previous, awayCount: 1, updatedAt };
  return { status: status === 'confirm' ? 'unavailable' : status, awayCount: 0, updatedAt };
}
