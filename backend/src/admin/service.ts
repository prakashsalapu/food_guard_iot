import { progressForJobs } from '../deliveries/progress.js';
import { Prisma } from '../generated/prisma/client.js';
import { adminDb, donationSelect } from './repository.js';
import { pickupLocality } from '../donations/pickup-locality.js';

const db = adminDb;
const since = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
};
export type ListQuery = { page: number; limit: number; search?: string; status?: string };
const paging = (q: ListQuery) => ({ skip: (q.page - 1) * q.limit, take: q.limit });

export async function overview() {
  const start = since();
  const [roles, donationStates] = await Promise.all([
    db().user.groupBy({ by: ['role'], _count: { _all: true } }),
    db().donation.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);
  const deliveryStates = await db().delivery.groupBy({ by: ['status'], _count: { _all: true } });
  const [recentDonations, recentDeliveries] = await Promise.all([
    db().donation.findMany({ take: 6, orderBy: { created_at: 'desc' }, select: donationSelect }),
    db().delivery.findMany({ take: 6, orderBy: { request: { created_at: 'desc' } }, select: { id: true, status: true, checklist: true, pickup_at: true, completed_at: true, request: { select: { created_at: true } }, donation: { select: { category: true, description: true, quantity: true, unit: true, food_tags: true, allergens: true, prepared_at: true, use_by: true, photo_id: true } }, orphanage: { select: { profile: { select: { display_name: true } } } } } }),
  ]);
  const recentUsers = await db().user.findMany({ take: 6, orderBy: { created_at: 'desc' }, select: { id: true, email: true, role: true, created_at: true, profile: { select: { display_name: true } } } });
  const progressById = await progressForJobs(db(), recentDeliveries);
  const [donationMonths, deliveryMonths] = await Promise.all([
    db().$queryRaw<Array<{ month: Date; count: bigint }>>(Prisma.sql`SELECT date_trunc('month', created_at) AS month, count(*)::bigint AS count FROM donations WHERE created_at >= ${start} GROUP BY 1 ORDER BY 1`),
    db().$queryRaw<Array<{ month: Date; count: bigint }>>(Prisma.sql`SELECT date_trunc('month', completed_at) AS month, count(*)::bigint AS count FROM deliveries WHERE completed_at >= ${start} AND status = 'DELIVERED' GROUP BY 1 ORDER BY 1`),
  ]);
  const [openAlerts, enabledDevices] = await Promise.all([
    db().alert.count({ where: { status: 'OPEN' } }),
    db().iotDevice.count({ where: { enabled: true } }),
  ]);
  const roleCount = Object.fromEntries(roles.map(r => [r.role, r._count._all]));
  const donationCount = Object.fromEntries(donationStates.map(r => [r.status, r._count._all]));
  const deliveryCount = Object.fromEntries(deliveryStates.map(r => [r.status, r._count._all]));
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const key = d.toISOString().slice(0, 7);
    return { month: key, donations: Number(donationMonths.find(row => row.month.toISOString().slice(0, 7) === key)?.count ?? 0), deliveries: Number(deliveryMonths.find(row => row.month.toISOString().slice(0, 7) === key)?.count ?? 0) };
  });
  return {
    totals: { users: roles.reduce((sum, r) => sum + r._count._all, 0), donors: roleCount.DONOR ?? 0, volunteers: roleCount.VOLUNTEER ?? 0, orphanages: roleCount.ORPHANAGE ?? 0, donations: donationStates.reduce((sum, r) => sum + r._count._all, 0), availableDonations: donationCount.AVAILABLE ?? 0, reservedDonations: donationCount.RESERVED ?? 0, activeDeliveries: deliveryStates.filter(r => !['DELIVERED', 'REJECTED', 'CANCELLED'].includes(r.status)).reduce((sum, r) => sum + r._count._all, 0), completedDeliveries: deliveryCount.DELIVERED ?? 0, cancelledOrRejectedDeliveries: (deliveryCount.CANCELLED ?? 0) + (deliveryCount.REJECTED ?? 0), openAlerts, enabledDevices },
    distribution: roles.map(r => ({ name: r.role, count: r._count._all })), months,
    recentDonations: recentDonations.map(donationDto),
    recentDeliveries: recentDeliveries.map(d => { const progress = progressById.get(d.id)!; return { id: d.id, status: d.status, progressStatus: progress.current, progress, createdAt: d.request.created_at, category: d.donation.category, description: d.donation.description, quantity: d.donation.quantity.toString(), unit: d.donation.unit, foodTags: d.donation.food_tags, allergens: d.donation.allergens, preparedAt: d.donation.prepared_at, useBy: d.donation.use_by, photoId: d.donation.photo_id, orphanage: d.orphanage.profile?.display_name ?? null }; }),
    recentUsers: recentUsers.map(u => ({ id: u.id, email: u.email, role: u.role, createdAt: u.created_at, displayName: u.profile?.display_name ?? null })),
  };
}

export function donationDto(d: Prisma.DonationGetPayload<{ select: typeof donationSelect }>) {
  return { id: d.id, donorId: d.donor_id, donorEmail: d.donor.email, donorName: d.donor.profile?.display_name ?? null, category: d.category, description: d.description, quantity: d.quantity.toString(), unit: d.unit, foodTags: d.food_tags, allergens: d.allergens, storageHistory: d.storage_history, preparedAt: d.prepared_at, useBy: d.use_by, pickupAddress: d.pickup_address, pickupLocality: d.pickup_locality ?? pickupLocality(d.pickup_address), photoId: d.photo_id, status: d.status, createdAt: d.created_at, requests: d.requests.map(r => ({ id: r.id, status: r.status, createdAt: r.created_at, orphanageEmail: r.orphanage.email, orphanageName: r.orphanage.profile?.display_name ?? null, delivery: r.delivery })) };
}

export async function donations(q: ListQuery) {
  const where: Prisma.DonationWhereInput = { ...(q.search ? { OR: [{ description: { contains: q.search, mode: 'insensitive' } }, { donor: { email: { contains: q.search, mode: 'insensitive' } } }] } : {}), ...(q.status ? { status: q.status as Prisma.DonationWhereInput['status'] } : {}) };
  const [rows, total] = await Promise.all([db().donation.findMany({ where, orderBy: { created_at: 'desc' }, ...paging(q), select: donationSelect }), db().donation.count({ where })]);
  return { data: rows.map(donationDto), total, page: q.page, pages: Math.ceil(total / q.limit) };
}
export async function requests(q: ListQuery) {
  const where: Prisma.FoodRequestWhereInput = { ...(q.search ? { OR: [{ orphanage: { email: { contains: q.search, mode: 'insensitive' } } }, { donation: { description: { contains: q.search, mode: 'insensitive' } } }] } : {}), ...(q.status ? { status: q.status as Prisma.FoodRequestWhereInput['status'] } : {}) };
  const [rows, total] = await Promise.all([db().foodRequest.findMany({ where, orderBy: { created_at: 'desc' }, ...paging(q), select: { id: true, status: true, created_at: true, orphanage: { select: { id: true, email: true, profile: { select: { display_name: true } } } }, donation: { select: donationSelect }, delivery: { select: { id: true, status: true, volunteer: { select: { email: true } } } } } }), db().foodRequest.count({ where })]);
  return { data: rows.map(r => ({ id: r.id, status: r.status, createdAt: r.created_at, orphanage: { id: r.orphanage.id, email: r.orphanage.email, displayName: r.orphanage.profile?.display_name ?? null }, donation: donationDto(r.donation), delivery: r.delivery })), total, page: q.page, pages: Math.ceil(total / q.limit) };
}
export async function requirements(q: ListQuery) {
  const filter = Prisma.sql`
    WHERE (${q.status ?? null}::text IS NULL OR
      (CASE WHEN r.status='PENDING' AND r.required_by<=clock_timestamp() THEN 'EXPIRED' ELSE r.status::text END)=${q.status ?? null})
      AND (${q.search ?? null}::text IS NULL OR strpos(lower(r.description),lower(${q.search ?? null}))>0
        OR strpos(lower(u.email),lower(${q.search ?? null}))>0 OR strpos(lower(p.display_name),lower(${q.search ?? null}))>0)`;
  const [rows, counts] = await Promise.all([
    db().$queryRaw<Array<{ id: string; status: string; createdAt: Date; requiredBy: Date; category: string; quantity: string; unit: string; urgent: boolean; description: string; orphanageName: string; donorName: string | null; deliveryId: string | null; deliveryStatus: string | null }>>(Prisma.sql`
      SELECT r.id, CASE WHEN r.status='PENDING' AND r.required_by<=clock_timestamp() THEN 'EXPIRED' ELSE r.status::text END AS status,
        r.created_at AS "createdAt",r.required_by AS "requiredBy",r.category::text,r.quantity::text,r.unit::text,r.urgent,r.description,
        p.display_name AS "orphanageName", donor.display_name AS "donorName",d.id AS "deliveryId",d.status::text AS "deliveryStatus"
      FROM food_requirements r JOIN users u ON u.id=r.orphanage_id JOIN profiles p ON p.user_id=u.id
      LEFT JOIN profiles donor ON donor.user_id=r.donor_id LEFT JOIN deliveries d ON d.request_id=r.reservation_id
      ${filter} ORDER BY r.created_at DESC,r.id DESC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`),
    db().$queryRaw<Array<{ total: bigint }>>(Prisma.sql`SELECT count(*)::bigint AS total FROM food_requirements r
      JOIN users u ON u.id=r.orphanage_id JOIN profiles p ON p.user_id=u.id ${filter}`),
  ]);
  const total = Number(counts[0]?.total ?? 0);
  return { data: rows, total, page: q.page, pages: Math.ceil(total / q.limit) };
}
export async function deliveries(q: ListQuery) {
  const where: Prisma.DeliveryWhereInput = { ...(q.search ? { OR: [{ donation: { description: { contains: q.search, mode: 'insensitive' } } }, { volunteer: { email: { contains: q.search, mode: 'insensitive' } } }] } : {}), ...(q.status === 'ACTIVE' ? { status: { notIn: ['DELIVERED', 'REJECTED', 'CANCELLED'] } } : q.status === 'CANCELLED_OR_REJECTED' ? { status: { in: ['CANCELLED', 'REJECTED'] } } : q.status ? { status: q.status as Prisma.DeliveryWhereInput['status'] } : {}) };
  const [rows, total] = await Promise.all([db().delivery.findMany({ where, orderBy: { request: { created_at: 'desc' } }, ...paging(q), select: { id: true, status: true, pickup_at: true, completed_at: true, request: { select: { created_at: true } }, donation: { select: donationSelect }, orphanage: { select: { id: true, email: true, profile: { select: { display_name: true, address: true } } } }, volunteer: { select: { id: true, email: true, profile: { select: { display_name: true } } } }, assignments: { orderBy: { start_at: 'desc' }, take: 1, select: { device: { select: { code: true, mode: true } }, start_at: true, end_at: true } } } }), db().delivery.count({ where })]);
  return { data: rows.map(r => ({ id: r.id, status: r.status, createdAt: r.request.created_at, pickupAt: r.pickup_at, completedAt: r.completed_at, donation: donationDto(r.donation), orphanage: { id: r.orphanage.id, email: r.orphanage.email, displayName: r.orphanage.profile?.display_name ?? null, address: r.orphanage.profile?.address ?? null }, volunteer: r.volunteer ? { id: r.volunteer.id, email: r.volunteer.email, displayName: r.volunteer.profile?.display_name ?? null } : null, assignment: r.assignments[0] ?? null })), total, page: q.page, pages: Math.ceil(total / q.limit) };
}
