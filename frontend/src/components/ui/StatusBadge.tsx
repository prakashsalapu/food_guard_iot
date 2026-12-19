import type { ReactNode } from 'react';
import './status-badge.css';
const tones: Record<string, string> = {
  AVAILABLE: 'available', AWAITING_CLAIM: 'available', RESERVED: 'reserved', ACCEPTED: 'reserved',
  ASSIGNED: 'assigned', HEADING_TO_PICKUP: 'assigned', PICKED_UP: 'picked-up',
  IN_DELIVERY: 'in-delivery', IN_TRANSIT: 'in-delivery', RESUMED: 'in-delivery',
  DELIVERED: 'delivered', DISTRIBUTED: 'delivered', HOLD: 'hold', ON_HOLD: 'hold',
  EXPIRED: 'expired', CANCELLED: 'cancelled', REJECTED: 'rejected',
  APPROVED: 'available', SUSPENDED: 'rejected', PENDING: 'reserved',
};
export function StatusBadge({ status, children }: { status: string; children?: ReactNode }) {
  const key = status.trim().toUpperCase().replace(/[ -]+/g, '_');
  const text = key === 'HOLD' || key === 'ON_HOLD' ? 'On Hold' : key.toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  return <span className={`fg-status-badge fg-status-badge--${tones[key] ?? 'neutral'}`} data-status={key}>{children ?? text}</span>;
}
