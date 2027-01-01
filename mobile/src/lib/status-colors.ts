export function statusColors(status: string, dark = false) {
  const key = status.trim().toUpperCase().replace(/[ -]+/g, '_');
  if (dark) {
    if (['EXPIRED', 'REJECTED', 'SUSPENDED', 'CANCELLED'].includes(key)) return { color: '#FF777E', backgroundColor: '#3B2224' };
    if (['HOLD', 'ON_HOLD', 'RESERVED', 'ACCEPTED', 'PENDING'].includes(key)) return { color: '#F5B85C', backgroundColor: '#3A2D18' };
    if (['ASSIGNED', 'HEADING_TO_PICKUP', 'PICKED_UP', 'IN_DELIVERY', 'IN_TRANSIT', 'RESUMED'].includes(key)) return { color: '#BBD8FF', backgroundColor: '#203F54' };
    if (['AVAILABLE', 'AWAITING_CLAIM', 'APPROVED', 'DELIVERED', 'DISTRIBUTED'].includes(key)) return { color: '#46EAA0', backgroundColor: '#123B28' };
    return { color: '#DCE5DF', backgroundColor: '#111B17' };
  }
  if (['AVAILABLE', 'AWAITING_CLAIM', 'APPROVED'].includes(key)) return { color: '#166534', backgroundColor: '#dcfce7' };
  if (['RESERVED', 'ACCEPTED', 'PENDING'].includes(key)) return { color: '#78350f', backgroundColor: '#fef3c7' };
  if (['ASSIGNED', 'HEADING_TO_PICKUP'].includes(key)) return { color: '#3730a3', backgroundColor: '#e0e7ff' };
  if (key === 'PICKED_UP') return { color: '#155e75', backgroundColor: '#cffafe' };
  if (['IN_DELIVERY', 'IN_TRANSIT', 'RESUMED'].includes(key)) return { color: '#1e40af', backgroundColor: '#dbeafe' };
  if (['DELIVERED', 'DISTRIBUTED'].includes(key)) return { color: '#ffffff', backgroundColor: '#15803d' };
  if (['HOLD', 'ON_HOLD'].includes(key)) return { color: '#9a3412', backgroundColor: '#ffedd5' };
  if (key === 'EXPIRED') return { color: '#991b1b', backgroundColor: '#fee2e2' };
  if (['REJECTED', 'SUSPENDED'].includes(key)) return { color: '#9f1239', backgroundColor: '#ffe4e6' };
  return { color: '#374151', backgroundColor: '#f3f4f6' };
}
