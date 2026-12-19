import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireOperational } from '../auth/middleware.js';
import { getPrisma } from '../database/client.js';
import { Prisma } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import { protectToken, tokenDigest } from './push-security.js';
import { decodeCursor } from '../donations/schemas.js';
import { AuthError } from '../auth/service.js';

async function readWithConnectionRetry<T>(read: () => Promise<T>): Promise<T> {
  try { return await read(); }
  catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !['P1001', 'P1002', 'P2039'].includes(error.code)) throw error;
    await new Promise(resolve => setTimeout(resolve, 150));
    return read();
  }
}

export const notificationRouter = Router();
notificationRouter.use(['/notifications', '/me/contact-consent'], authenticate, requireOperational);
const device = z.strictObject({ token: z.string().min(20).max(4096) });
notificationRouter.post('/notifications/devices', async (req, res, next) => {
  try {
    const { token } = device.parse(req.body);
    if (!env.FCM_ENABLED || !env.JWT_SECRET) { res.status(503).json({ code: 'PUSH_UNAVAILABLE', message: 'Push notifications are unavailable.' }); return; }
    const owner_id = res.locals.principal!.id;
    const session_family_id = res.locals.principal!.familyId!;
    await getPrisma().pushToken.upsert({ where: { token_digest: tokenDigest(token) },
      create: { owner_id, session_family_id, token_digest: tokenDigest(token), protected_token: protectToken(token, env.JWT_SECRET) },
      update: { owner_id, session_family_id, protected_token: protectToken(token, env.JWT_SECRET) } });
    res.status(204).end();
  } catch (error) { next(error); }
});
notificationRouter.delete('/notifications/devices', async (req, res, next) => {
  try {
    const { token } = device.parse(req.body);
    await getPrisma().pushToken.deleteMany({ where: { owner_id: res.locals.principal!.id, token_digest: tokenDigest(token) } });
    res.status(204).end();
  } catch (error) { next(error); }
});
notificationRouter.get('/me/contact-consent', async (_req, res, next) => {
  try { const profile = await getPrisma().profile.findUniqueOrThrow({ where: { user_id: res.locals.principal!.id }, select: { contact_consent: true } }); res.json({ data: { consent: profile.contact_consent } }); }
  catch (error) { next(error); }
});
notificationRouter.patch('/me/contact-consent', async (req, res, next) => {
  try {
    const { consent } = z.strictObject({ consent: z.boolean() }).parse(req.body);
    await getPrisma().profile.update({ where: { user_id: res.locals.principal!.id }, data: { contact_consent: consent } });
    res.json({ data: { consent } });
  } catch (error) { next(error); }
});
notificationRouter.get('/notifications', async (req, res, next) => {
  try {
    const query = z.strictObject({ cursor: z.string().max(1000).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
    let cursor: ReturnType<typeof decodeCursor>;
    try { cursor = decodeCursor(query.cursor); }
    catch { throw new AuthError(400, 'VALIDATION_ERROR', 'Invalid notification cursor.'); }
    const owner_id = res.locals.principal!.id;
    const [inbox] = await readWithConnectionRetry(() => getPrisma().$queryRaw<Array<{
      items: Array<{ id: string; eventId: string; kind: string; resourceId: string; createdAt: string; readAt: string | null }>;
      unread: number;
    }>>(Prisma.sql`SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',n.id,'eventId',n.event_id,'kind',n.kind,'resourceId',n.resource_id,
        'createdAt',to_char(n.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'readAt',n.read_at,
        'availability', CASE WHEN n.kind='DONATION_AVAILABLE' AND EXISTS (SELECT 1 FROM donations d WHERE d.id=n.resource_id AND d.status IN ('RESERVED','IN_DELIVERY') AND NOT EXISTS (SELECT 1 FROM food_requests r WHERE r.donation_id=d.id AND r.orphanage_id=${owner_id}::uuid AND r.status='ACCEPTED')) THEN 'ALREADY_RESERVED'
          WHEN n.kind='DELIVERY_AVAILABLE' AND EXISTS (SELECT 1 FROM deliveries j WHERE j.id=n.resource_id AND j.volunteer_id IS NOT NULL AND j.volunteer_id<>${owner_id}::uuid AND j.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD')) THEN 'ALREADY_ASSIGNED' ELSE NULL END) ORDER BY n.created_at DESC,n.id DESC), '[]'::jsonb) AS items,
      (SELECT count(*)::integer FROM notifications WHERE owner_id=${owner_id}::uuid AND read_at IS NULL) AS unread
      FROM (SELECT id,event_id,kind,resource_id,created_at,read_at FROM notifications
        WHERE owner_id=${owner_id}::uuid
        ${cursor ? Prisma.sql`AND (created_at,id)<(${cursor.createdAt}::timestamptz,${cursor.id}::uuid)` : Prisma.empty}
        ORDER BY created_at DESC,id DESC LIMIT ${query.limit + 1}) n`));
    const items = inbox!.items.slice(0, query.limit);
    const last = items.at(-1);
    const nextCursor = inbox!.items.length > query.limit && last ? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id })).toString('base64url') : null;
    res.json({ data: { items, unread: inbox!.unread, nextCursor } });

  } catch (error) { next(error); }
});
notificationRouter.get('/notifications/unread-count', async (_req, res, next) => {
  try { res.json({ data: { unread: await readWithConnectionRetry(() => getPrisma().notification.count({ where: { owner_id: res.locals.principal!.id, read_at: null } })) } }); }
  catch (error) { next(error); }
});
notificationRouter.patch('/notifications/:id', async (req, res, next) => {
  try {
    const id = z.uuid().parse(req.params.id);
    z.strictObject({ read: z.literal(true) }).parse(req.body);
    const owner_id = res.locals.principal!.id;
    const result = await getPrisma().notification.updateMany({ where: { id, owner_id, read_at: null }, data: { read_at: new Date() } });
    if (!result.count && !(await getPrisma().notification.count({ where: { id, owner_id } }))) { res.status(404).json({ code: 'NOT_FOUND', message: 'Notification not found.' }); return; }
    res.json({ data: { id, read: true } });
  } catch (error) { next(error); }
});
notificationRouter.post('/notifications/read-all', async (_req, res, next) => {
  try { const result = await getPrisma().notification.updateMany({ where: { owner_id: res.locals.principal!.id, read_at: null }, data: { read_at: new Date() } }); res.json({ data: { updated: result.count } }); }
  catch (error) { next(error); }
});
