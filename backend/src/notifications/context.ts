import { Prisma } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import type { getPrisma } from '../database/client.js';
import type { NotificationContext } from './content.js';

// One bounded query for a push batch; names are restricted to the notification owner.
export async function pushContexts(db: ReturnType<typeof getPrisma>, ids: string[]) {
  if (!ids.length) return new Map<string, NotificationContext>();
  const rows = await db.$queryRaw<Array<{ id: string; context: NotificationContext }>>(Prisma.sql`
    SELECT o.id, jsonb_build_object(
      'category', ${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`COALESCE(r.category::text,d.category::text)` : Prisma.sql`d.category::text`},
      'quantity', ${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`COALESCE(r.quantity,d.quantity)::text` : Prisma.sql`d.quantity::text`},
      'unit', ${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`COALESCE(r.unit::text,d.unit::text)` : Prisma.sql`d.unit::text`},
      'donorName', CASE WHEN (u.role='ORPHANAGE' AND j.orphanage_id=n.owner_id) OR (u.role='VOLUNTEER' AND j.volunteer_id=n.owner_id) THEN donor.display_name END,
      'organizationName', CASE WHEN (u.role='DONOR' AND (n.kind LIKE 'FOOD_REQUIREMENT_%' OR d.donor_id=n.owner_id)) OR (u.role='VOLUNTEER' AND j.volunteer_id=n.owner_id) THEN organization.display_name END,
      'deadline', ${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`CASE WHEN n.kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT') AND r.status='PENDING' THEN r.required_by END` : Prisma.sql`NULL`},
      'distanceM', ${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`CASE WHEN n.kind IN ('FOOD_REQUIREMENT_AVAILABLE','FOOD_REQUIREMENT_URGENT') AND u.role='DONOR' AND r.status='PENDING' THEN round(ST_Distance(viewer.service_point,r.location)) END` : Prisma.sql`NULL`}) AS context
    FROM outbox o JOIN push_tokens t ON t.id::text=o.destination
    JOIN notifications n ON n.id::text=o.payload->>'notificationId' AND n.owner_id=t.owner_id
    JOIN users u ON u.id=n.owner_id
    ${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`LEFT JOIN food_requirements r ON n.kind LIKE 'FOOD_REQUIREMENT_%' AND r.id=n.resource_id` : Prisma.empty}
    LEFT JOIN deliveries j ON n.kind NOT LIKE 'FOOD_REQUIREMENT_%' AND n.kind NOT IN ('DONATION_AVAILABLE','DONATION_RESERVED') AND j.id=n.resource_id
    LEFT JOIN donations d ON d.id=CASE WHEN n.kind IN ('DONATION_AVAILABLE','DONATION_RESERVED') THEN n.resource_id ELSE j.donation_id END
    LEFT JOIN profiles donor ON donor.user_id=d.donor_id
    LEFT JOIN profiles viewer ON viewer.user_id=n.owner_id
    LEFT JOIN profiles organization ON organization.user_id=${env.FOOD_REQUIREMENTS_ENABLED ? Prisma.sql`COALESCE(r.orphanage_id,j.orphanage_id)` : Prisma.sql`j.orphanage_id`}
    WHERE o.channel='FCM' AND o.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})`);
  return new Map(rows.map(row => [row.id, row.context]));
}
