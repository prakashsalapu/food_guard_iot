export function hideUnclaimedPickup(status: string, availability?: string | null) {
  return status === 'AWAITING_CLAIM' || !!availability;
}

export function matchingActiveDelivery<T extends { id: string }>(activeId: string | undefined, data: T | undefined) {
  return activeId !== undefined && data?.id === activeId ? data : undefined;
}
