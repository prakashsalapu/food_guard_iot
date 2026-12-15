import { Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../donations/repository.js';
import { env } from '../config/env.js';

// Reuse the original availability event so profile edits cannot duplicate alerts.
export async function notifyAvailableFood(tx: Tx, ownerId?: string, donationId?: string) {
  return tx.$executeRaw(Prisma.sql`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
    SELECT p.user_id,e.id,'DONATION_AVAILABLE',d.id
    FROM profiles p JOIN users u ON u.id=p.user_id
    JOIN capacities c ON c.orphanage_id=p.user_id
    JOIN donations d ON d.unit=c.unit JOIN users donor ON donor.id=d.donor_id
    JOIN LATERAL (SELECT id FROM audit_logs WHERE entity_type='DONATION' AND entity_id=d.id
      AND to_state='AVAILABLE' ORDER BY timestamp DESC,id DESC LIMIT 1) e ON true
    WHERE u.role='ORPHANAGE' AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
      AND (donor.approval='APPROVED' OR (donor.approval='PENDING' AND donor.verified_at IS NOT NULL))
      AND d.status='AVAILABLE' AND d.use_by>clock_timestamp() AND c.maximum-c.reserved>=d.quantity
      AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
      ${ownerId ? Prisma.sql`AND p.user_id=${ownerId}::uuid` : Prisma.empty}
      ${donationId ? Prisma.sql`AND d.id=${donationId}::uuid` : Prisma.empty}
    ON CONFLICT(owner_id,event_id) DO NOTHING`);
}

export async function notifyAvailableTasks(tx: Tx, ownerId: string) {
  return tx.$executeRaw`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
    SELECT p.user_id,e.id,'DELIVERY_AVAILABLE',j.id
    FROM profiles p JOIN users u ON u.id=p.user_id
    JOIN deliveries j ON j.status='AWAITING_CLAIM' AND j.volunteer_id IS NULL
    JOIN donations d ON d.id=j.donation_id JOIN food_requests r ON r.id=j.request_id
    JOIN users donor ON donor.id=d.donor_id JOIN users recipient ON recipient.id=j.orphanage_id
    JOIN LATERAL (SELECT id FROM audit_logs WHERE
      (entity_type='DONATION' AND entity_id=d.id AND to_state='RESERVED') OR
      (entity_type='DELIVERY' AND entity_id=j.id AND from_state='ASSIGNED' AND to_state='AWAITING_CLAIM')
      ORDER BY timestamp DESC,id DESC LIMIT 1) e ON true
    WHERE p.user_id=${ownerId}::uuid AND p.available AND u.role='VOLUNTEER'
      AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
      AND (donor.approval='APPROVED' OR (donor.approval='PENDING' AND donor.verified_at IS NOT NULL))
      AND (recipient.approval='APPROVED' OR (recipient.approval='PENDING' AND recipient.verified_at IS NOT NULL))
      AND d.status='RESERVED' AND r.status='ACCEPTED' AND d.use_by>clock_timestamp()
      AND ST_DWithin(p.service_point,d.pickup_point,${env.MATCH_RADIUS_M})
      AND NOT EXISTS (SELECT 1 FROM deliveries busy WHERE busy.volunteer_id=p.user_id
        AND busy.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))
    ON CONFLICT(owner_id,event_id) DO NOTHING`;
}
