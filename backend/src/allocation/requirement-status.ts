import { Prisma } from '../generated/prisma/client.js';
import { markWorkflowChange, type Tx } from '../donations/repository.js';
import { env } from '../config/env.js';

type DeliveryAction = 'claim' | 'pickup' | 'transit' | 'receipt' | 'demo-receipt';
const transitions: Record<DeliveryAction, { from: 'ACCEPTED' | 'IN_PROGRESS'; to: 'IN_PROGRESS' | 'FULFILLED'; delivery: 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' }> = {
  claim: { from: 'ACCEPTED', to: 'IN_PROGRESS', delivery: 'ASSIGNED' },
  pickup: { from: 'ACCEPTED', to: 'IN_PROGRESS', delivery: 'PICKED_UP' },
  transit: { from: 'ACCEPTED', to: 'IN_PROGRESS', delivery: 'IN_TRANSIT' },
  receipt: { from: 'IN_PROGRESS', to: 'FULFILLED', delivery: 'DELIVERED' },
  'demo-receipt': { from: 'IN_PROGRESS', to: 'FULFILLED', delivery: 'DELIVERED' },
};

export async function syncRequirementFromDelivery(tx: Tx, deliveryId: string, action: string, actorId: string, trace: string) {
  if (!Object.hasOwn(transitions, action)) return;
  // The requirement migration is intentionally optional until approved.
  const [schema] = await tx.$queryRaw<Array<{ available: boolean }>>`SELECT to_regclass('food_requirements') IS NOT NULL AS available`;
  if (!schema?.available) return;
  const transition = transitions[action as DeliveryAction];
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`UPDATE food_requirements r
    SET status=${transition.to}::"RequirementStatus", updated_at=clock_timestamp()
    FROM deliveries d WHERE d.id=${deliveryId}::uuid AND r.reservation_id=d.request_id
      AND r.status=${transition.from}::"RequirementStatus" AND d.status=${transition.delivery}::"DeliveryStatus"
      ${transition.to === 'FULFILLED' ? Prisma.sql`AND d.completed_at IS NOT NULL` : Prisma.empty}
    RETURNING r.id`);
  if (!rows.length) return;
  await tx.auditLog.create({ data: { actor_id: actorId, entity_type: 'FOOD_REQUIREMENT', entity_id: rows[0]!.id,
    from_state: transition.from, to_state: transition.to, reason: 'Delivery lifecycle updated.', request_id: trace } });
  markWorkflowChange(tx);
}

// Close only the current terminal attempt. Clearing its link permits a fresh
// reservation while the original donation, reservation, delivery and audit remain.
export async function recoverRequirement(tx: Tx, deliveryId: string, actorId: string | null, trace: string, cancelByRecipient = false) {
  const [schema] = await tx.$queryRaw<Array<{ available: boolean }>>`SELECT to_regclass('food_requirements') IS NOT NULL AS available`;
  if (!schema?.available) return;
  const rows = await tx.$queryRaw<Array<{ id: string; owner: string; donor: string | null; previous: string; next: string; reservation: string }>>(Prisma.sql`
    WITH candidate AS (
      SELECT r.id,r.status::text AS previous,r.orphanage_id AS owner,r.donor_id AS donor,r.reservation_id AS reservation,
        CASE WHEN ${cancelByRecipient} THEN 'CANCELLED' WHEN r.required_by<=clock_timestamp() THEN 'EXPIRED' ELSE 'PENDING' END AS next
      FROM food_requirements r JOIN deliveries d ON d.request_id=r.reservation_id
      WHERE d.id=${deliveryId}::uuid AND d.status IN ('CANCELLED','REJECTED') AND r.status IN ('ACCEPTED','IN_PROGRESS')
        AND NOT EXISTS (SELECT 1 FROM deliveries active WHERE active.request_id=r.reservation_id AND active.status IN ('AWAITING_CLAIM','ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD'))
      FOR UPDATE OF r
    ) UPDATE food_requirements r SET status=c.next::"RequirementStatus", donor_id=NULL,reservation_id=NULL,updated_at=clock_timestamp()
      FROM candidate c WHERE r.id=c.id AND r.status::text=c.previous
      RETURNING r.id,c.owner,c.donor,c.previous,c.next,c.reservation`);
  const row = rows[0];
  if (!row) return;
  const event = await tx.auditLog.create({ data: { actor_id: actorId, entity_type: 'FOOD_REQUIREMENT', entity_id: row.id,
    from_state: row.previous, to_state: row.next, reason: `Delivery attempt closed; reservation ${row.reservation}.`, request_id: trace } });
  if (row.next === 'PENDING') await tx.$executeRaw(Prisma.sql`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
    SELECT u.id,${event.id}::uuid,${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`CASE WHEN r.urgent THEN 'FOOD_REQUIREMENT_URGENT' ELSE 'FOOD_REQUIREMENT_AVAILABLE' END` : Prisma.sql`'FOOD_REQUIREMENT_AVAILABLE'`},r.id FROM food_requirements r
    JOIN profiles p ON ST_DWithin(p.service_point,r.location,${env.MATCH_RADIUS_M}) JOIN users u ON u.id=p.user_id
    WHERE r.id=${row.id}::uuid AND r.status='PENDING' AND r.required_by>clock_timestamp() AND u.role='DONOR'
      AND (u.approval='APPROVED' OR (u.approval='PENDING' AND u.verified_at IS NOT NULL))
    ON CONFLICT(owner_id,event_id) DO NOTHING`);
  await tx.notification.createMany({ data: [...new Set([row.owner, row.donor].filter((id): id is string => !!id))].map(owner_id => ({ owner_id, event_id: event.id, kind: 'FOOD_REQUIREMENT_' + row.next, resource_id: row.id })), skipDuplicates: true });
  markWorkflowChange(tx, true);
}

export async function expirePendingRequirements(tx: Tx, trace: string) {
  const [schema] = await tx.$queryRaw<Array<{ available: boolean }>>`SELECT to_regclass('food_requirements') IS NOT NULL AS available`;
  if (!schema?.available) return;
  const rows = await tx.$queryRaw<Array<{ id: string; owner: string }>>`WITH due AS (
    SELECT id FROM food_requirements WHERE status='PENDING' AND required_by<=clock_timestamp()
    ORDER BY required_by,id LIMIT 25 FOR UPDATE SKIP LOCKED
  ) UPDATE food_requirements r SET status='EXPIRED',updated_at=clock_timestamp()
    FROM due WHERE r.id=due.id AND r.status='PENDING' AND r.required_by<=clock_timestamp()
    RETURNING r.id,r.orphanage_id AS owner`;
  for (const row of rows) {
    const event = await tx.auditLog.create({ data: { entity_type: 'FOOD_REQUIREMENT', entity_id: row.id, from_state: 'PENDING', to_state: 'EXPIRED', reason: 'Needed-by time reached.', request_id: trace } });
    await tx.notification.create({ data: { owner_id: row.owner, event_id: event.id, kind: 'FOOD_REQUIREMENT_EXPIRED', resource_id: row.id } });
    await tx.$executeRaw`INSERT INTO notifications(owner_id,event_id,kind,resource_id)
      SELECT DISTINCT owner_id,${event.id}::uuid,'FOOD_REQUIREMENT_EXPIRED',${row.id}::uuid FROM notifications
      WHERE resource_id=${row.id}::uuid AND kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT')
      ON CONFLICT(owner_id,event_id) DO NOTHING`;
  }
  if (rows.length) markWorkflowChange(tx, true);
}
