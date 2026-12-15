import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireOperational } from '../auth/middleware.js';
import { getPrisma } from '../database/client.js';
import { Prisma } from '../generated/prisma/client.js';

async function readWithConnectionRetry<T>(read: () => Promise<T>): Promise<T> {
  try { return await read(); }
  catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !['P1001', 'P1002', 'P2039'].includes(error.code)) throw error;
    await new Promise(resolve => setTimeout(resolve, 150));
    return read();
  }
}

export const notificationRouter = Router();
notificationRouter.use(authenticate, requireOperational);
notificationRouter.get('/notifications', async (_req, res, next) => {
  try {
    const owner_id = res.locals.principal!.id;
    const items = await readWithConnectionRetry(() => getPrisma().notification.findMany({ where: { owner_id }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: 50 }));
    const unread = await readWithConnectionRetry(() => getPrisma().notification.count({ where: { owner_id, read_at: null } }));
    res.json({ data: { items: items.map(n => ({ id: n.id, kind: n.kind, resourceId: n.resource_id, createdAt: n.created_at.toISOString(), readAt: n.read_at?.toISOString() ?? null })), unread } });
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
